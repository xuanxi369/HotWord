import { describe, expect, it } from 'vitest';
import { buildRoster, parseAddress } from '../../src/seating/lib/roster';
import type { SheetData } from '../../src/seating/lib/schema';
import { createManualPlan } from '../../src/seating/lib/workspace';

function makeSheet(entries: Record<string, string>): SheetData {
  return {
    name: '名单',
    cells: Object.entries(entries).map(([address, text]) => ({
      address,
      ...parseAddress(address),
      text,
    })),
  };
}

describe('手动分区初始方案', () => {
  it('将三列名单中的一条数据读取为一人，保留前导零，忽略表头', () => {
    const sheets = [makeSheet({
      A1: '姓名', B1: '手机号', C1: '单位',
      A2: '测试嘉宾', B2: '0012345', C2: '测试单位',
    })];
    const plan = createManualPlan(sheets);
    const review = buildRoster(plan, sheets);

    expect(plan.zones[0].sources[0]).toMatchObject({
      range: 'A2:C2', mode: 'table', nameColumn: 'A', phoneColumn: 'B', organizationColumn: 'C',
    });
    expect(plan.ignoredCells.map(({ address }) => address)).toEqual(['A1', 'B1', 'C1']);
    expect(review.people).toMatchObject([
      { sourceAddress: 'A2', name: '测试嘉宾', phone: '0012345', organization: '测试单位' },
    ]);
    expect(review.unassigned).toEqual([]);
  });

  it('识别偏移且不连续的名单字段，其他内容保留待核对', () => {
    const sheets = [makeSheet({
      A1: '会议名单',
      B3: '联系 电话', D3: '参会人姓名', E3: '职位', F3: '未映射字段',
      B5: '0001234', D5: '测试嘉宾', E5: '测试职务', F5: '原表数据',
    })];
    const plan = createManualPlan(sheets);
    const review = buildRoster(plan, sheets);

    expect(plan.zones[0].sources[0]).toMatchObject({
      range: 'B4:F5', mode: 'table', nameColumn: 'D', phoneColumn: 'B', titleColumn: 'E',
    });
    expect(review.people).toMatchObject([
      { sourceAddress: 'D5', name: '测试嘉宾', phone: '0001234', title: '测试职务' },
    ]);
    expect(review.unassigned.map(({ address, assignable }) => [address, assignable])).toEqual([
      ['A1', true], ['F3', true], ['F5', false],
    ]);
  });

  it('保留没有明确表头的座次网格，拒绝推断重复姓名列', () => {
    const grid = [makeSheet({ B2: '测试一', D2: '测试二', B4: '测试三' })];
    const plan = createManualPlan(grid);
    expect(plan.zones[0].sources[0]).toMatchObject({ range: 'B2:D4', mode: 'grid' });
    expect(buildRoster(plan, grid).people.map(({ name }) => name)).toEqual([
      '测试一', '测试二', '测试三',
    ]);

    const ambiguous = [makeSheet({ A1: '姓名', B1: '参会人姓名', C1: '手机号', A2: '测试嘉宾' })];
    const ambiguousPlan = createManualPlan(ambiguous);
    expect(ambiguousPlan.ignoredCells).toEqual([]);
    expect(ambiguousPlan.zones[0].sources[0].mode).toBe('grid');
  });

  it('只有名单表头时保留可编辑方案，同时生成零条人员记录', () => {
    const sheets = [makeSheet({ B2: '姓 名', C2: '工作单位' })];
    const plan = createManualPlan(sheets);
    expect(plan.zones[0].sources[0]).toMatchObject({ range: 'B2:C2', mode: 'table' });
    expect(buildRoster(plan, sheets).people).toEqual([]);
  });

  it('在单列名单里识别姓名表头并保留下方的姓名', () => {
    const sheets = [makeSheet({ C1: '姓名', C3: '测试嘉宾' })];
    const plan = createManualPlan(sheets);
    expect(plan.zones[0].sources[0]).toMatchObject({ range: 'C2:C3', mode: 'table' });
    expect(buildRoster(plan, sheets).people.map(({ name }) => name)).toEqual(['测试嘉宾']);
  });
});
