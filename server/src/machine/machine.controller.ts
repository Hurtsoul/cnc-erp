import { Controller, Get, Post, Put, Delete, Body, Param, Query, ForbiddenException, BadRequestException } from '@nestjs/common';
import { MachineService } from './machine.service';
import { AuthService } from '../auth/auth.service';

@Controller('machines')
export class MachineController {
  constructor(
    private readonly machineService: MachineService,
    private readonly authService: AuthService,
  ) {}

  @Get()
  async getMachines() {
    return await this.machineService.getMachinesWithOperators();
  }

  // 获取机器状态和当前操作员工
  @Get('status/operators')
  async getMachinesWithOperators() {
    return await this.machineService.getMachinesWithOperators();
  }

  @Get(':id')
  async getMachine(@Param('id') id: string) {
    // 支持数字ID和机台编号两种方式
    // 如果是纯数字，尝试作为机台编号查询（1=CNC-01）
    if (/^\d+$/.test(id)) {
      const numId = parseInt(id);
      // 如果数字在 1-40 范围内，按机台编号查询
      if (numId >= 1 && numId <= 40) {
        return await this.machineService.getMachineByNo(id);
      }
      // 否则按数据库ID查询
      return await this.machineService.getMachineById(numId);
    }
    // 非数字，按机台编号查询（如 CNC-01）
    return await this.machineService.getMachineByNo(id);
  }

  @Post()
  async createMachine(
    @Body() body: {
      name: string;
      machine_no: string;
      description?: string;
    }
  ) {
    return await this.machineService.createMachine(body);
  }

  @Put(':id')
  async updateMachine(
    @Param('id') id: string,
    @Body() body: {
      name?: string;
      status?: string;
      description?: string;
    }
  ) {
    return await this.machineService.updateMachine(parseInt(id), body);
  }

  @Delete(':id')
  async deleteMachine(@Param('id') id: string) {
    return await this.machineService.deleteMachine(parseInt(id));
  }

  // 更新机器状态（开机、调机、修机）- 需要管理权限
  @Put(':id/machine-status')
  async updateMachineStatus(
    @Param('id') id: string,
    @Body() body: { machine_status: string; employee_id?: number }
  ) {
    // 权限验证
    if (body.employee_id) {
      const permission = await this.authService.checkManagePermission(body.employee_id)
      if (!permission.canManage) {
        throw new ForbiddenException('您没有权限修改机器状态，请联系管理员或授权人员')
      }
    }
    return await this.machineService.updateMachineStatus(parseInt(id), body.machine_status);
  }

  // 更新机器生产信息（无需员工关联）- 需要管理权限
  @Post(':id/production-info')
  async updateProductionInfo(
    @Param('id') id: string,
    @Body() body: {
      part_number?: string;
      process_name?: string;
      cavity_count?: number;
      setup_time?: number;
      output_quantity?: number;
      production_time?: number;
      order_id?: number;
      order_no?: string;
      process_id?: number;
      process_ids?: number[]; // 多选工序ID列表
      setup_person?: string;
      updated_by?: number;
    }
  ) {
    // 权限验证
    if (body.updated_by) {
      const permission = await this.authService.checkManagePermission(body.updated_by)
      if (!permission.canManage) {
        throw new ForbiddenException('您没有权限修改生产信息，请联系管理员或授权人员')
      }
    }

    // 必填校验：生产信息必须填写完整，否则不允许录入（保证报表数据完整）
    const isBlank = (v: unknown) =>
      v === undefined || v === null || (typeof v === 'string' && v.trim() === '')
    const requiredFields: Array<{ key: keyof typeof body; label: string }> = [
      { key: 'part_number', label: '产品型号' },
      { key: 'process_name', label: '工序名称' },
      { key: 'cavity_count', label: '模具腔数' },
      { key: 'setup_time', label: '调机时间' },
      { key: 'output_quantity', label: '班产数量' },
      { key: 'production_time', label: '生产时间' },
      { key: 'setup_person', label: '调机员' }
    ]
    const missing = requiredFields
      .filter(f => isBlank(body[f.key] as unknown))
      .map(f => f.label)
    if (missing.length > 0) {
      throw new BadRequestException(`生产信息未填全，无法录入，请补充：${missing.join('、')}`)
    }
    const numericFields: Array<{ key: keyof typeof body; label: string }> = [
      { key: 'cavity_count', label: '模具腔数' },
      { key: 'setup_time', label: '调机时间' },
      { key: 'output_quantity', label: '班产数量' },
      { key: 'production_time', label: '生产时间' }
    ]
    const invalidNumber = numericFields
      .filter(f => body[f.key] !== undefined && (Number.isNaN(Number(body[f.key])) || Number(body[f.key]) < 0))
      .map(f => f.label)
    if (invalidNumber.length > 0) {
      throw new BadRequestException(`${invalidNumber[0]}必须为不小于 0 的数字`)
    }

    return await this.machineService.updateProductionInfo(parseInt(id), body);
  }

  // 强制重置所有机台状态（管理员权限）
  @Post('reset-all')
  async resetAllMachines(@Body() body: { employee_id: number }) {
    // 权限验证 - 只有管理员可以执行
    const permission = await this.authService.checkManagePermission(body.employee_id);
    if (!permission.canManage) {
      throw new ForbiddenException('只有管理员或授权人员可以执行此操作');
    }
    return await this.machineService.resetAllMachines();
  }

  /**
   * 管理员直接上机（为指定机器分配操作员）
   */
  @Post(':id/assign-operator')
  async assignOperator(
    @Param('id') id: string,
    @Body() body: { employee_id: number; admin_id: number; skip_end_previous?: boolean }
  ) {
    // 权限验证 - 只有管理员可以执行
    const permission = await this.authService.checkManagePermission(body.admin_id);
    if (!permission.canManage) {
      throw new ForbiddenException('只有管理员可以执行此操作');
    }
    return await this.machineService.assignOperator(parseInt(id), body.employee_id, body.admin_id, body.skip_end_previous || false);
  }

  /**
   * 重置单台机器状态（管理员权限）
   */
  @Post('reset/:machineId')
  async resetMachine(
    @Param('machineId') machineId: string,
    @Body() body: { employee_id: number }
  ) {
    const permission = await this.authService.checkManagePermission(body.employee_id);
    if (!permission.canManage) {
      throw new ForbiddenException('只有管理员或授权人员可以执行此操作');
    }
    return await this.machineService.resetMachine(Number(machineId));
  }
}
