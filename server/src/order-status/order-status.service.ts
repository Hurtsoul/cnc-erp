import { Injectable } from '@nestjs/common';
import { getSupabaseClient } from '../storage/database/supabase-client';
import { NotificationService } from '../notification/notification.service';

// 订单状态定义
export const ORDER_STATUS = {
  PENDING: 'pending',           // 待排产
  PRODUCING: 'producing',       // 生产中
  TO_OUTSOURCE: 'to_outsource', // 待外发
  OUTSOURCED: 'outsourced',     // 外发中
  TO_PACK: 'to_pack',           // 待包装
  SHIPPED: 'shipped',           // 已发货
  INVOICED: 'invoiced',         // 已开票
  PAID: 'paid',                 // 已回款
  PAUSED: 'paused',             // 暂停
  CANCELLED: 'cancelled',       // 已取消
} as const;

export type OrderStatus = typeof ORDER_STATUS[keyof typeof ORDER_STATUS];

// 状态中文名称映射
export const STATUS_LABELS: Record<string, string> = {
  [ORDER_STATUS.PENDING]: '待排产',
  [ORDER_STATUS.PRODUCING]: '生产中',
  [ORDER_STATUS.TO_OUTSOURCE]: '待外发',
  [ORDER_STATUS.OUTSOURCED]: '外发中',
  [ORDER_STATUS.TO_PACK]: '待包装',
  [ORDER_STATUS.SHIPPED]: '已发货',
  [ORDER_STATUS.INVOICED]: '已开票',
  [ORDER_STATUS.PAID]: '已回款',
  [ORDER_STATUS.PAUSED]: '暂停',
  [ORDER_STATUS.CANCELLED]: '已取消',
};

// 正常状态流转顺序
const NORMAL_FLOW = [
  ORDER_STATUS.PENDING,
  ORDER_STATUS.PRODUCING,
  ORDER_STATUS.TO_OUTSOURCE,
  ORDER_STATUS.OUTSOURCED,
  ORDER_STATUS.TO_PACK,
  ORDER_STATUS.SHIPPED,
  ORDER_STATUS.INVOICED,
  ORDER_STATUS.PAID,
];

@Injectable()
export class OrderStatusService {
  constructor(private readonly notificationService: NotificationService) {}

  /**
   * 获取订单当前状态
   */
  async getOrderStatus(orderId: number) {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('orders')
      .select('id, order_no, status, assigned_to')
      .eq('id', orderId)
      .single();

    if (error || !data) {
      throw new Error('订单不存在');
    }

    return data;
  }

  /**
   * 推进订单状态
   */
  async advanceStatus(
    orderId: number,
    operator: string,
    note?: string,
  ) {
    const client = getSupabaseClient();
    
    // 获取当前订单
    const order = await this.getOrderStatus(orderId);
    const currentStatus = order.status;

    // 检查是否已取消
    if (currentStatus === ORDER_STATUS.CANCELLED) {
      throw new Error('订单已取消，无法继续推进');
    }

    // 如果当前是暂停状态，恢复到之前的状态
    if (currentStatus === ORDER_STATUS.PAUSED) {
      // 从日志中获取暂停前的状态
      const { data: logs } = await client
        .from('status_logs')
        .select('from_status')
        .eq('order_id', orderId)
        .eq('to_status', ORDER_STATUS.PAUSED)
        .order('created_at', { ascending: false })
        .limit(1);

      if (!logs || logs.length === 0) {
        throw new Error('无法找到暂停前的状态');
      }

      const previousStatus = logs[0].from_status;
      await this.updateStatus(orderId, previousStatus, currentStatus, operator, note);
      await this.logStatusChange(orderId, currentStatus, previousStatus, operator, note);
      await this.notifyStatusChange(order, currentStatus, previousStatus, operator, note);

      return {
        code: 200,
        msg: '状态已恢复',
        data: {
          orderId,
          fromStatus: currentStatus,
          toStatus: previousStatus,
          operator,
        },
      };
    }

    // 兼容历史状态（旧版本订单）：先映射到新状态机再推进
    const LEGACY_STATUS_MAP: Record<string, string> = {
      review: ORDER_STATUS.PENDING,
      scheduled: ORDER_STATUS.PENDING,
      in_progress: ORDER_STATUS.PRODUCING,
      qc: ORDER_STATUS.PRODUCING,
      completed: ORDER_STATUS.SHIPPED,
      overdue: ORDER_STATUS.PRODUCING,
    };
    const normalizedStatus = LEGACY_STATUS_MAP[currentStatus] || currentStatus;

    // 找到当前状态在正常流程中的位置
    const currentIndex = NORMAL_FLOW.indexOf(normalizedStatus as any);
    if (currentIndex === -1) {
      throw new Error('当前状态无法推进');
    }

    // 检查是否已是最终状态
    if (currentIndex === NORMAL_FLOW.length - 1) {
      throw new Error('订单已完成，无法继续推进');
    }

    // 推进到下一个状态
    const nextStatus = NORMAL_FLOW[currentIndex + 1];
    await this.updateStatus(orderId, nextStatus, currentStatus, operator, note);
    await this.logStatusChange(orderId, currentStatus, nextStatus, operator, note);
    await this.notifyStatusChange(order, currentStatus, nextStatus, operator, note);

    return {
      code: 200,
      msg: '状态已推进',
      data: {
        orderId,
        fromStatus: currentStatus,
        toStatus: nextStatus,
        operator,
      },
    };
  }

  /**
   * 暂停订单
   */
  async pauseOrder(orderId: number, operator: string, note?: string) {
    const client = getSupabaseClient();
    const order = await this.getOrderStatus(orderId);
    const currentStatus = order.status;

    // 已取消的订单不能暂停
    if (currentStatus === ORDER_STATUS.CANCELLED) {
      throw new Error('订单已取消，无法暂停');
    }

    // 已暂停的订单不能重复暂停
    if (currentStatus === ORDER_STATUS.PAUSED) {
      throw new Error('订单已处于暂停状态');
    }

    await this.updateStatus(orderId, ORDER_STATUS.PAUSED, currentStatus, operator, note);
    await this.logStatusChange(orderId, currentStatus, ORDER_STATUS.PAUSED, operator, note);
    await this.notifyStatusChange(order, currentStatus, ORDER_STATUS.PAUSED, operator, note);

    return {
      code: 200,
      msg: '订单已暂停',
      data: {
        orderId,
        fromStatus: currentStatus,
        toStatus: ORDER_STATUS.PAUSED,
        operator,
      },
    };
  }

  /**
   * 取消订单
   */
  async cancelOrder(orderId: number, operator: string, note: string) {
    const client = getSupabaseClient();
    const order = await this.getOrderStatus(orderId);
    const currentStatus = order.status;

    // 已取消的订单不能重复取消
    if (currentStatus === ORDER_STATUS.CANCELLED) {
      throw new Error('订单已处于取消状态');
    }

    // 已回款的订单不能取消
    if (currentStatus === ORDER_STATUS.PAID) {
      throw new Error('订单已回款，无法取消');
    }

    await this.updateStatus(orderId, ORDER_STATUS.CANCELLED, currentStatus, operator, note);
    await this.logStatusChange(orderId, currentStatus, ORDER_STATUS.CANCELLED, operator, note);
    await this.notifyStatusChange(order, currentStatus, ORDER_STATUS.CANCELLED, operator, note);

    return {
      code: 200,
      msg: '订单已取消',
      data: {
        orderId,
        fromStatus: currentStatus,
        toStatus: ORDER_STATUS.CANCELLED,
        operator,
      },
    };
  }

  /**
   * 获取订单状态日志
   */
  async getStatusLogs(orderId: number) {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('status_logs')
      .select('*')
      .eq('order_id', orderId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error('获取状态日志失败');
    }

    return {
      code: 200,
      msg: 'success',
      data: data || [],
    };
  }

  /**
   * 更新订单状态
   */
  private async updateStatus(
    orderId: number,
    newStatus: string,
    oldStatus: string,
    operator: string,
    note?: string,
  ) {
    const client = getSupabaseClient();
    
    // 构建更新数据
    const updateData: any = {
      status: newStatus,
      updated_at: new Date().toISOString(),
    };

    // 根据状态更新相关日期字段
    if (newStatus === ORDER_STATUS.SHIPPED) {
      updateData.ship_date = new Date().toISOString();
    } else if (newStatus === ORDER_STATUS.INVOICED) {
      updateData.invoice_date = new Date().toISOString();
    }

    const { error } = await client
      .from('orders')
      .update(updateData)
      .eq('id', orderId);

    if (error) {
      throw new Error('更新订单状态失败');
    }
  }

  /**
   * 记录状态变更日志
   */
  private async logStatusChange(
    orderId: number,
    fromStatus: string,
    toStatus: string,
    operator: string,
    note?: string,
  ) {
    const client = getSupabaseClient();
    const { error } = await client
      .from('status_logs')
      .insert({
        order_id: orderId,
        from_status: fromStatus,
        to_status: toStatus,
        operator,
        note,
      });

    if (error) {
      console.error('记录状态日志失败:', error);
    }
  }

  /**
   * 发送状态变更通知
   */
  private async notifyStatusChange(
    order: any,
    fromStatus: string,
    toStatus: string,
    operator: string,
    note?: string,
  ) {
    try {
      const client = getSupabaseClient();
      
      // 获取 webhook URL
      const { data: config } = await client
        .from('notification_settings')
        .select('webhook_url')
        .eq('key', 'wechat_webhook_url')
        .single();

      if (!config?.webhook_url) {
        return;
      }

      const fromLabel = STATUS_LABELS[fromStatus] || fromStatus;
      const toLabel = STATUS_LABELS[toStatus] || toStatus;
      
      let message = `## 📋 订单状态变更\n\n`;
      message += `**订单号:** ${order.order_no}\n\n`;
      message += `**状态:** ${fromLabel} → ${toLabel}\n\n`;
      message += `**操作人:** ${operator}\n\n`;
      
      if (note) {
        message += `**备注:** ${note}\n\n`;
      }

      // 特殊状态的通知
      if (toStatus === ORDER_STATUS.PAUSED) {
        message = `## ⏸️ 订单暂停\n\n${message}`;
      } else if (toStatus === ORDER_STATUS.CANCELLED) {
        message = `## ❌ 订单取消\n\n${message}`;
      } else if (toStatus === ORDER_STATUS.PAID) {
        message = `## ✅ 订单完成\n\n${message}`;
      }

      await this.notificationService.sendWechatNotification(config.webhook_url, message);
    } catch (error) {
      console.error('发送状态变更通知失败:', error);
    }
  }
}
