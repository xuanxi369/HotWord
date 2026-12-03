import { z } from 'zod';
import { planSchema, sheetSchema, type Plan, type SheetData, type SourceCell } from './schema';
import { buildRoster, columnName, parseAddress } from './roster';
import { appliedSeatingSchema } from './seating-plans';

const text = z.string().max(512);
export const workspaceSchema = z
  .object({
    sheets: z.array(sheetSchema).max(20),
    selectedSheets: z.array(z.string().min(1).max(64)).max(20),
    excelName: z.string().max(255),
    imageName: z.string().max(255),
    image: z
      .string()
      .max(3_000_000)
      .refine(
        (value) =>
          !value ||
          value === '/seating-demo-venue.svg' ||
          /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value),
      ),
    plan: planSchema.nullable(),
    manualMappingApplied: z.boolean().default(false),
    seating: z.record(z.string().regex(/^[A-Za-z0-9_-]{1,32}$/), appliedSeatingSchema).default({}),
    overrides: z.record(
      z.string(),
      z
        .object({
          name: text.optional(),
          phone: text.optional(),
          organization: text.optional(),
          title: text.optional(),
          zoneId: z.string().max(32).optional(),
        })
        .strict(),
    ),
    excluded: z.array(z.string()).max(4000),
    manualAssignments: z.record(z.string(), z.string().max(32)),
    notes: z.string().max(1500),
    demo: z.boolean(),
    resultModel: z.string().max(256),
  })
  .strict();
export type Workspace = z.infer<typeof workspaceSchema>;

export function emptyWorkspace(): Workspace {
  return {
    sheets: [],
    selectedSheets: [],
    excelName: '',
    imageName: '',
    image: '',
    plan: null,
    manualMappingApplied: false,
    seating: {},
    overrides: {},
    excluded: [],
    manualAssignments: {},
    notes: '',
    demo: false,
    resultModel: '',
  };
}
export const hasWorkspace = (workspace: Workspace) =>
  !!(workspace.sheets.length || workspace.image || workspace.notes);

export function validateWorkspace(value: unknown): Workspace {
  const workspace = workspaceSchema.parse(value);
  const names = new Set<string>();
  for (const sheet of workspace.sheets) {
    if (names.has(sheet.name)) throw new Error('草稿的工作表名称重复。');
    names.add(sheet.name);
    const addresses = new Set<string>();
    for (const cell of sheet.cells) {
      const position = parseAddress(cell.address);
      if (
        addresses.has(cell.address) ||
        position.row !== cell.row ||
        position.column !== cell.column
      )
        throw new Error('草稿的单元格坐标无效。');
      addresses.add(cell.address);
    }
  }
  if (
    new Set(workspace.selectedSheets).size !== workspace.selectedSheets.length ||
    workspace.selectedSheets.some((name) => !names.has(name))
  )
    throw new Error('草稿的工作表选择无效。');
  if (workspace.plan)
    buildRoster(
      workspace.plan,
      workspace.sheets.filter((sheet) => workspace.selectedSheets.includes(sheet.name)),
      workspace,
    );
  return workspace;
}

const manualHeaderFields = [
  ['nameColumn', /^(?:姓名|人员姓名|嘉宾姓名|参会人姓名|参会人员姓名|name|fullname)$/iu],
  ['phoneColumn', /^(?:手机号|手机号码|手机|电话|电话号码|联系电话|联系手机|phone|mobile)$/iu],
  ['organizationColumn', /^(?:单位|单位名称|工作单位|所属单位|公司|公司名称|机构|机构名称|organization|company)$/iu],
  ['titleColumn', /^(?:职务|职位|岗位|职称|title|jobtitle|position)$/iu],
] as const;

type ManualHeaderField = (typeof manualHeaderFields)[number][0];

function findManualHeader(sheet: SheetData, singleColumn: boolean) {
  const matchesByRow = new Map<number, { field: ManualHeaderField; cell: SourceCell }[]>();
  for (const cell of sheet.cells) {
    const label = cell.text.normalize('NFKC').replace(/\s+/gu, '');
    const field = manualHeaderFields.find(([, pattern]) => pattern.test(label))?.[0];
    if (!field) continue;
    const matches = matchesByRow.get(cell.row) ?? [];
    matches.push({ field, cell });
    matchesByRow.set(cell.row, matches);
  }

  const candidates = [...matchesByRow].filter(
    ([, matches]) =>
      (singleColumn || matches.length > 1) && matches.some(({ field }) => field === 'nameColumn'),
  );
  if (candidates.length !== 1) return;
  const [row, matches] = candidates[0];
  if (new Set(matches.map(({ field }) => field)).size !== matches.length) return;
  return { row, matches };
}

export function createManualPlan(sheets: SheetData[]): Plan {
  const sheet = sheets.find((candidate) => candidate.cells.length);
  if (!sheet) throw new Error('选中的工作表没有可用数据。');
  const rows = sheet.cells.map((cell) => cell.row);
  const columns = sheet.cells.map((cell) => cell.column);
  const lastRow = Math.max(...rows);
  const header = findManualHeader(sheet, Math.min(...columns) === Math.max(...columns));
  // A header-only sheet still needs a valid range so the editor can be opened.
  const firstRow = header ? Math.min(header.row + 1, lastRow) : Math.min(...rows);
  const sourceColumns = header
    ? [
        ...header.matches.map(({ cell }) => cell.column),
        ...sheet.cells.filter((cell) => cell.row >= firstRow).map((cell) => cell.column),
      ]
    : columns;
  const firstColumn = columnName(Math.min(...sourceColumns));
  const lastColumn = columnName(Math.max(...sourceColumns));
  const fieldColumn = (field: ManualHeaderField) => {
    const match = header?.matches.find((candidate) => candidate.field === field);
    return match ? columnName(match.cell.column) : null;
  };
  return {
    summary: '手动整理：请根据会场图设置各分区和人员来源范围。',
    warnings: [],
    ignoredCells: header?.matches.map(({ cell }) => ({
      sheet: sheet.name,
      address: cell.address,
      reason: '名单字段表头',
    })) ?? [],
    zones: [
      {
        id: 'A',
        label: 'A区',
        position: '',
        rows: null,
        columns: null,
        direction: 'unknown',
        confidence: 'high',
        bbox: null,
        sources: [
          {
            sheet: sheet.name,
            range: `${firstColumn}${firstRow}:${lastColumn}${lastRow}`,
            mode: header ? 'table' : 'grid',
            nameColumn: fieldColumn('nameColumn'),
            phoneColumn: fieldColumn('phoneColumn'),
            organizationColumn: fieldColumn('organizationColumn'),
            titleColumn: fieldColumn('titleColumn'),
          },
        ],
      },
    ],
  };
}
