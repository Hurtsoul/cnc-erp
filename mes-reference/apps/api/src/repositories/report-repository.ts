import { pool } from "../db";

function toNumber(value: unknown) {
  if (value === null || value === undefined) return value;
  return Number(value);
}

const reportList = [
  ["project-progress", "项目进度：延期订单、即将到期订单、各项目当前环节"],
  ["production-efficiency", "生产效率：各工序用时、等待时间、外发周期"],
  ["quality-analysis", "品质分析：不良率、不良原因排行、供应商品质表现、返工次数"],
  ["warehouse-analysis", "仓库分析：库存金额、库存预警、材料批次使用、出入库趋势"],
  ["delivery-analysis", "交付分析：准时交付率、延期原因、客户订单完成情况"],
  ["workload", "人员 / 部门工作量：项目经理、品质、仓库、生产任务量"]
] as const;

export function listReports() {
  return reportList.map(([code, description]) => ({ code, description }));
}

export async function projectProgressReport() {
  const summary = await pool.query(
    `
      select
        count(*) as projects_count,
        count(*) filter (where status = 'ACTIVE') as active_count,
        count(*) filter (where due_date < current_date and status not in ('COMPLETED', 'CLOSED', 'CANCELLED')) as overdue_count,
        count(*) filter (where due_date between current_date and current_date + interval '7 days') as due_soon_count
      from projects
    `
  );
  const byStatus = await pool.query("select status, count(*) as count from projects group by status order by status");
  const currentSteps = await pool.query(
    `
      select p.id, p.project_no, p.name, p.status, min(pt.sequence_no) as current_sequence, min(pt.name) as current_step
      from projects p
      left join parts pa on pa.project_id = p.id
      left join process_tasks pt on pt.part_id = pa.id and pt.status not in ('COMPLETED', 'CANCELLED')
      group by p.id
      order by p.created_at desc
      limit 100
    `
  );
  return {
    summary: {
      projectsCount: toNumber(summary.rows[0].projects_count),
      activeCount: toNumber(summary.rows[0].active_count),
      overdueCount: toNumber(summary.rows[0].overdue_count),
      dueSoonCount: toNumber(summary.rows[0].due_soon_count)
    },
    byStatus: byStatus.rows.map((row) => ({ status: row.status, count: toNumber(row.count) })),
    currentSteps: currentSteps.rows.map((row) => ({
      projectId: row.id,
      projectNo: row.project_no,
      name: row.name,
      status: row.status,
      currentSequence: toNumber(row.current_sequence),
      currentStep: row.current_step
    }))
  };
}

export async function productionEfficiencyReport() {
  const byProcess = await pool.query(
    `
      select name, count(*) as tasks_count, sum(completed_quantity) as completed_quantity,
        sum(defective_quantity) as defective_quantity, sum(labor_hours) as labor_hours
      from process_tasks
      group by name
      order by tasks_count desc
    `
  );
  const outsourcingCycle = await pool.query(
    `
      select status, count(*) as count,
        avg(extract(epoch from (coalesce(actual_return_at, now()) - sent_at)) / 86400) filter (where sent_at is not null) as avg_days
      from outsourcing_orders
      group by status
      order by status
    `
  );
  return {
    byProcess: byProcess.rows.map((row) => ({
      processName: row.name,
      tasksCount: toNumber(row.tasks_count),
      completedQuantity: toNumber(row.completed_quantity),
      defectiveQuantity: toNumber(row.defective_quantity),
      laborHours: toNumber(row.labor_hours)
    })),
    outsourcingCycle: outsourcingCycle.rows.map((row) => ({
      status: row.status,
      count: toNumber(row.count),
      avgDays: toNumber(row.avg_days)
    }))
  };
}

export async function qualityAnalysisReport() {
  const byResult = await pool.query("select result, count(*) as count from quality_inspections group by result order by result");
  const reasons = await pool.query(
    `
      select defect_reason, count(*) as count
      from nonconformance_records
      group by defect_reason
      order by count desc
      limit 20
    `
  );
  const bySeverity = await pool.query("select severity, count(*) as count from nonconformance_records group by severity order by severity");
  return {
    byResult: byResult.rows.map((row) => ({ result: row.result, count: toNumber(row.count) })),
    defectReasons: reasons.rows.map((row) => ({ defectReason: row.defect_reason, count: toNumber(row.count) })),
    bySeverity: bySeverity.rows.map((row) => ({ severity: row.severity, count: toNumber(row.count) }))
  };
}

export async function warehouseAnalysisReport() {
  const inventory = await pool.query(
    `
      select inventory_type, status, count(*) as items_count, sum(quantity) as quantity
      from inventory_items
      group by inventory_type, status
      order by inventory_type, status
    `
  );
  const movements = await pool.query(
    `
      select movement_type, count(*) as count, sum(quantity) as quantity
      from inventory_movements
      where occurred_at >= now() - interval '30 days'
      group by movement_type
      order by movement_type
    `
  );
  return {
    inventory: inventory.rows.map((row) => ({
      inventoryType: row.inventory_type,
      status: row.status,
      itemsCount: toNumber(row.items_count),
      quantity: toNumber(row.quantity)
    })),
    movementsLast30Days: movements.rows.map((row) => ({
      movementType: row.movement_type,
      count: toNumber(row.count),
      quantity: toNumber(row.quantity)
    }))
  };
}

export async function deliveryAnalysisReport() {
  const byStatus = await pool.query("select status, count(*) as count from shipments group by status order by status");
  const shipped = await pool.query(
    `
      select count(*) as shipped_count,
        count(*) filter (where shipped_at::date <= planned_ship_date) as on_time_count
      from shipments
      where status in ('SHIPPED', 'DELIVERED')
    `
  );
  return {
    byStatus: byStatus.rows.map((row) => ({ status: row.status, count: toNumber(row.count) })),
    summary: {
      shippedCount: toNumber(shipped.rows[0].shipped_count),
      onTimeCount: toNumber(shipped.rows[0].on_time_count)
    }
  };
}

export async function workloadReport() {
  const processTasks = await pool.query(
    `
      select u.display_name, count(pt.id) as tasks_count
      from process_tasks pt
      left join users u on u.id = pt.assigned_user_id
      group by u.display_name
      order by tasks_count desc
    `
  );
  const qualityTasks = await pool.query(
    `
      select u.display_name, count(qi.id) as inspections_count
      from quality_inspections qi
      left join users u on u.id = qi.inspector_user_id
      group by u.display_name
      order by inspections_count desc
    `
  );
  return {
    processTasks: processTasks.rows.map((row) => ({ userName: row.display_name ?? "未分配", tasksCount: toNumber(row.tasks_count) })),
    qualityTasks: qualityTasks.rows.map((row) => ({ userName: row.display_name ?? "未分配", inspectionsCount: toNumber(row.inspections_count) }))
  };
}
