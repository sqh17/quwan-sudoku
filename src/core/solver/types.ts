/**
 * 求解器公共类型 —— 严格对齐《开发规格书 V1.1》§7.1
 */

export interface SolverState {
  size: number;
  boxH: number;                    // 每宫行数
  boxW: number;                    // 每宫列数
  grid: Int8Array;                 // 当前盘面，0 = 空
  candidates: Int16Array;          // 位掩码，bit(v-1) 表示 v 可填
}

export type UnitKind = 'row' | 'col' | 'box';

/**
 * 文案上下文 —— 模板填充所需的结构化信息。
 *
 * 为什么单独抽出来：文案不能靠 explanation 字符串拼接，
 * 因为 §7.3 要求「同一技巧至少 3 套模板随机选取」，
 * 而模板占位符（{行/列/宫}、{v}、{排除的数字}、{a}/{b}）必须由技巧本身提供。
 */
export interface HintContext {
  /** 盘面阶数（4 / 6 / 9），文案中「1 到 {n}」需要 */
  size: number;
  /** 推理发生在哪个单元 */
  unitKind: UnitKind;
  /** 单元序号：行号 / 列号 / 宫号（0-based，渲染时 +1） */
  unitIndex: number;
  /** 要填入的数字（L1-L4） */
  value?: number;
  /** 被排除的数字集合（L4 用于说明「同行同列同宫已出现」，L5 用于说明排除对象） */
  excludedValues?: number[];
  /** 显性数对的两个数字（L5b） */
  pairValues?: [number, number];
  /** L5 的子类型：pointing（宫→线）/ claiming（线→宫）/ pair（数对） */
  subType?: 'pointing' | 'claiming' | 'pair';
}

export interface HintStep {
  level: number;                                   // 1..8
  technique: TechniqueName;
  targetCell?: { r: number; c: number };           // 可确定填数的格子
  targetValue?: number;
  evidenceCells: Array<{ r: number; c: number }>;  // 绿色高亮
  eliminatedCells: Array<{ r: number; c: number; val: number }>; // 红色删除线
  explanation: string;                             // 大白话（由 §7.3 模板生成）
  /** 文案上下文，供 UI 需要时二次生成文案（如切换语言） */
  context?: HintContext;
}

export type TechniqueName =
  | 'LAST_REMAINING'
  | 'HIDDEN_SINGLE_BOX'
  | 'HIDDEN_SINGLE_LINE'
  | 'NAKED_SINGLE'
  | 'POINTING_OR_PAIR'
  // 以下为 Lv6-8 预留，MVP 不实现
  | 'HIDDEN_PAIR'
  | 'X_WING'
  | 'XY_WING';

export interface Technique {
  readonly level: number;
  readonly name: TechniqueName;
  /** 找到一处可应用的推理；返回 null 表示本技巧当前不适用 */
  find(state: SolverState): HintStep | null;
}
