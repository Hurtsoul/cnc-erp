import { pgTable, serial, timestamp, varchar, integer, text, boolean, numeric, index } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"


export const healthCheck = pgTable("health_check", {
	id: serial().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow(),
});

// 员工表
export const employees = pgTable(
	"employees",
	{
		id: serial().primaryKey(),
		name: varchar("name", { length: 100 }).notNull(),
		employee_no: varchar("employee_no", { length: 50 }).notNull().unique(),
		password: varchar("password", { length: 255 }).notNull().default('123456'), // 默认密码123456
		position: varchar("position", { length: 100 }),
		phone: varchar("phone", { length: 20 }),
		is_active: boolean("is_active").default(true).notNull(),
		created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updated_at: timestamp("updated_at", { withTimezone: true }),
	},
	(table) => [
		index("employees_employee_no_idx").on(table.employee_no),
		index("employees_is_active_idx").on(table.is_active),
	]
);

// 打卡记录表
export const attendanceRecords = pgTable(
	"attendance_records",
	{
		id: serial().primaryKey(),
		employee_id: integer("employee_id").notNull().references(() => employees.id),
		machine_id: integer("machine_id").references(() => cncMachines.id),
		clock_in_time: timestamp("clock_in_time", { withTimezone: true }),
		clock_out_time: timestamp("clock_out_time", { withTimezone: true }),
		date: varchar("date", { length: 10 }).notNull(), // YYYY-MM-DD 格式
		note: text("note"),
		created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		index("attendance_records_employee_id_idx").on(table.employee_id),
		index("attendance_records_machine_id_idx").on(table.machine_id),
		index("attendance_records_date_idx").on(table.date),
	]
);

// CNC设备表
export const cncMachines = pgTable(
	"cnc_machines",
	{
		id: serial().primaryKey(),
		name: varchar("name", { length: 100 }).notNull(),
		machine_no: varchar("machine_no", { length: 50 }).notNull().unique(),
		status: varchar("status", { length: 20 }).notNull().default('idle'), // idle, running, maintenance
		description: text("description"),
		is_active: boolean("is_active").default(true).notNull(),
		created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updated_at: timestamp("updated_at", { withTimezone: true }),
	},
	(table) => [
		index("cnc_machines_machine_no_idx").on(table.machine_no),
		index("cnc_machines_status_idx").on(table.status),
	]
);

// 订单/需求表
export const orders = pgTable(
	"orders",
	{
		id: serial().primaryKey(),
		order_no: varchar("order_no", { length: 50 }).notNull().unique(),
		customer_name: varchar("customer_name", { length: 200 }).notNull(),
		product_name: varchar("product_name", { length: 200 }).notNull(),
		part_number: varchar("part_number", { length: 100 }), // 料号
		quantity: integer("quantity").notNull().default(1),
		completed_quantity: integer("completed_quantity").notNull().default(0), // 已完成数量
		priority: integer("priority").notNull().default(1), // 1-低, 2-中, 3-高
		status: varchar("status", { length: 20 }).notNull().default('pending'), // pending, processing, completed
		description: text("description"),
		deadline: timestamp("deadline", { withTimezone: true }),
		arrival_date: timestamp("arrival_date", { withTimezone: true }), // 到货日期
		created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updated_at: timestamp("updated_at", { withTimezone: true }),
	},
	(table) => [
		index("orders_order_no_idx").on(table.order_no),
		index("orders_status_idx").on(table.status),
		index("orders_priority_idx").on(table.priority),
		index("orders_deadline_idx").on(table.deadline),
		index("orders_part_number_idx").on(table.part_number),
	]
);

// 排程/工序表
export const schedules = pgTable(
	"schedules",
	{
		id: serial().primaryKey(),
		order_id: integer("order_id").notNull().references(() => orders.id),
		machine_id: integer("machine_id").notNull().references(() => cncMachines.id),
		process_name: varchar("process_name", { length: 200 }).notNull(),
		start_time: timestamp("start_time", { withTimezone: true }).notNull(),
		end_time: timestamp("end_time", { withTimezone: true }).notNull(),
		status: varchar("status", { length: 20 }).notNull().default('pending'), // pending, in_progress, completed
		progress: numeric("progress", { precision: 5, scale: 2 }).notNull().default('0'), // 0.00 - 100.00
		planned_quantity: integer("planned_quantity").notNull().default(0), // 计划生产数量
		completed_quantity: integer("completed_quantity").notNull().default(0), // 已完成数量
		assigned_employee_id: integer("assigned_employee_id").references(() => employees.id),
		note: text("note"),
		created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updated_at: timestamp("updated_at", { withTimezone: true }),
	},
	(table) => [
		index("schedules_order_id_idx").on(table.order_id),
		index("schedules_machine_id_idx").on(table.machine_id),
		index("schedules_status_idx").on(table.status),
		index("schedules_start_time_idx").on(table.start_time),
		index("schedules_assigned_employee_id_idx").on(table.assigned_employee_id),
	]
);

// 员工机器关联表（记录员工当前正在操作的机器）
export const employeeMachines = pgTable(
	"employee_machines",
	{
		id: serial().primaryKey(),
		employee_id: integer("employee_id").notNull().references(() => employees.id),
		machine_id: integer("machine_id").notNull().references(() => cncMachines.id),
		date: varchar("date", { length: 10 }).notNull(), // YYYY-MM-DD 格式
		start_time: timestamp("start_time", { withTimezone: true }).defaultNow().notNull(),
		end_time: timestamp("end_time", { withTimezone: true }), // 为空表示正在操作
		status: varchar("status", { length: 20 }).notNull().default('active'), // active, ended
		note: text("note"),
		created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		index("employee_machines_employee_id_idx").on(table.employee_id),
		index("employee_machines_machine_id_idx").on(table.machine_id),
		index("employee_machines_date_idx").on(table.date),
		index("employee_machines_status_idx").on(table.status),
	]
);

// 生产记录表（记录每台机器的生产数量）
export const productionRecords = pgTable(
	"production_records",
	{
		id: serial().primaryKey(),
		schedule_id: integer("schedule_id").notNull().references(() => schedules.id),
		machine_id: integer("machine_id").notNull().references(() => cncMachines.id),
		order_id: integer("order_id").notNull().references(() => orders.id),
		employee_id: integer("employee_id").notNull().references(() => employees.id),
		quantity: integer("quantity").notNull().default(0), // 本次生产数量
		record_time: timestamp("record_time", { withTimezone: true }).defaultNow().notNull(),
		note: text("note"),
		created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		index("production_records_schedule_id_idx").on(table.schedule_id),
		index("production_records_machine_id_idx").on(table.machine_id),
		index("production_records_order_id_idx").on(table.order_id),
		index("production_records_employee_id_idx").on(table.employee_id),
		index("production_records_record_time_idx").on(table.record_time),
	]
);
