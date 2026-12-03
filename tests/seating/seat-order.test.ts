import { describe, expect, it } from 'vitest';
import {
  calculateSeating,
  seatingOptionsSchema,
  type SeatingOptions,
  type SeatingResult,
} from '../../src/seating/lib/seat-order';

function options(changes: Partial<SeatingOptions> = {}): SeatingOptions {
  return {
    rule: 'center',
    rows: [5],
    facing: 'toward-viewer',
    prioritySide: 'left',
    center: 'auto',
    blockAfter: [],
    guestRow: 1,
    guestCount: 0,
    priorities: {},
    fixed: {},
    ...changes,
  };
}

const people = (count: number) => Array.from({ length: count }, (_, index) => ({
  id: String(index + 1),
  organization: '',
}));
const numbers = (result: SeatingResult) => result.seats.map((seat) => seat.number);
const names = (result: SeatingResult) => result.seats.map((seat) => seat.personId ?? null);

describe('按分区规则排座', () => {
  it('正式会议主席台的单中心和双中心均从落座者左手边判断', () => {
    const odd = calculateSeating(people(5), options());
    const even = calculateSeating(people(6), options({ rows: [6] }));
    expect(numbers(odd)).toEqual([5, 3, 1, 2, 4]);
    expect(numbers(even)).toEqual([5, 3, 1, 2, 4, 6]);
    expect(names(even)).toEqual(['5', '3', '1', '2', '4', '6']);
  });

  it('依据落座方向反转左右，涉外右优先也得到镜像座次', () => {
    const expected = [4, 2, 1, 3, 5];
    expect(numbers(calculateSeating(people(5), options({ prioritySide: 'right' })))).toEqual(expected);
    expect(numbers(calculateSeating(people(5), options({ facing: 'away-from-viewer' })))).toEqual(expected);
    expect(numbers(calculateSeating(people(6), options({ rows: [6], prioritySide: 'right' })))).toEqual([6, 4, 2, 1, 3, 5]);
  });

  it('单中心安排偶数人时保留空席并校验物理中心', () => {
    const placed = calculateSeating(people(6), options({ rows: [7], center: 'single' }));
    expect(names(placed)).toEqual([null, '5', '3', '1', '2', '4', '6']);
    const invalid = calculateSeating(people(6), options({ rows: [6], center: 'single' }));
    expect(invalid.error).toContain('正中的实体座位');
    expect(invalid.unseated).toHaveLength(6);
  });

  it('过道不计入座位，过道两侧内席先排并依次向外扩展', () => {
    const path = calculateSeating(people(8), options({ rows: [5, 3], center: 'aisle' }));
    expect(numbers(path)).toEqual([3, 1, 2, 4, 5, 6, 7, 8]);
    expect(path.seats.at(-1)).toMatchObject({ row: 2, column: 3 });
    expect(calculateSeating(people(1), options({ rows: [1], center: 'aisle' })).error).toContain('两侧');
  });

  it('顺排每排同向，蛇形在偶数排折返并支持每排不同座数', () => {
    const rows = [3, 2, 4];
    const facing = 'away-from-viewer';
    const straight = calculateSeating(people(9), options({ rule: 'sequential', rows, facing }));
    const serpentine = calculateSeating(people(9), options({ rule: 'serpentine', rows, facing }));
    expect(numbers(straight)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(numbers(serpentine)).toEqual([1, 2, 3, 5, 4, 6, 7, 8, 9]);
    expect(numbers(calculateSeating(people(5), options({ rule: 'serpentine', rows: [3, 2] })))).toEqual([3, 2, 1, 4, 5]);
  });

  it('优先序稳定，预留固定座，超容量人员仍完整保留在待排结果', () => {
    const result = calculateSeating(people(5), options({
      rule: 'sequential',
      rows: [3],
      facing: 'away-from-viewer',
      priorities: { '4': 1, '3': 1 },
      fixed: { '2': { row: 1, column: 2 } },
    }));
    expect(names(result)).toEqual(['3', '2', '4']);
    expect(result.unseated).toEqual(['1', '5']);
  });

  it('同一单位保持在一块，自动选择可以完整容纳的较小块', () => {
    const attendees = people(10).map((person, index) => ({
      ...person,
      organization: ['四人组', '三人甲', '三人乙', '四人组', '三人甲', '三人乙', '四人组', '三人甲', '三人乙', '四人组'][index],
    }));
    const result = calculateSeating(attendees, options({
      rule: 'blocks',
      rows: [10],
      blockAfter: [6],
      facing: 'away-from-viewer',
    }));
    expect(names(result)).toEqual(['2', '5', '8', '3', '6', '9', '1', '4', '7', '10']);
    expect(result.unseated).toEqual([]);
  });

  it('整组放不下时不跨块，其他可用席位还能给没有填写单位的人', () => {
    const attendees = people(5).map((person, index) => ({ ...person, organization: index < 3 ? '甲单位' : '' }));
    const result = calculateSeating(attendees, options({ rule: 'blocks', rows: [4], blockAfter: [2] }));
    expect(names(result)).toEqual([null, null, '5', '4']);
    expect(result.unseated).toEqual(['1', '2', '3']);
  });

  it('早到的小组会造成分块碎片时，尝试大组优先分块并保留块内优先顺序', () => {
    const attendees = people(12).map((person, index) => ({
      ...person,
      organization: index < 2 ? '' : index < 7 ? '甲单位' : '乙单位',
    }));
    const result = calculateSeating(attendees, options({
      rule: 'blocks',
      rows: [12],
      blockAfter: [6],
      facing: 'away-from-viewer',
    }));
    expect(names(result)).toEqual(['1', '3', '4', '5', '6', '7', '2', '8', '9', '10', '11', '12']);
    expect(result.unseated).toEqual([]);
  });

  it.each([false, true])('两块贪心都排不全时查找可行组合（带固定座 %s）', (withFixed) => {
    const sizes = [6, 5, 3, 2, 2, 2];
    const attendees = sizes.flatMap((size, group) => people(size).map(({ id }) => ({
      id: group + '-' + id,
      organization: '单位' + group,
    })));
    const split = withFixed ? 11 : 10;
    const fixed: SeatingOptions['fixed'] = {};
    if (withFixed) {
      attendees.push({ id: '固定甲', organization: '单位0' }, { id: '固定乙', organization: '' });
      fixed.固定甲 = { row: 1, column: 22 };
      fixed.固定乙 = { row: 1, column: 1 };
    }
    const result = calculateSeating(attendees, options({
      rule: 'blocks',
      rows: [split * 2],
      blockAfter: [split],
      facing: 'away-from-viewer',
      fixed,
    }));
    expect(result.unseated).toEqual([]);
    const seatedNames = names(result);
    const [groupA, groupB, groupC, groupD, groupE, groupF] = sizes.map((size, index) =>
      people(size).map(({ id }) => index + '-' + id),
    );
    const left = [...groupB, ...groupC, ...groupD];
    const right = [...groupA, ...groupE, ...groupF];
    if (withFixed) {
      left.unshift('固定乙');
      right.push('固定甲');
    }
    expect(seatedNames).toEqual([...left, ...right]);
  });

  it('固定座将同单位限制在该块，跨块固定同单位会提示纠正', () => {
    const attendees = [{ id: '甲1', organization: '甲' }, { id: '甲2', organization: '甲' }];
    const layout = options({ rule: 'blocks', rows: [4], blockAfter: [2], facing: 'away-from-viewer' });
    const result = calculateSeating(attendees, { ...layout, fixed: { '甲1': { row: 1, column: 4 } } });
    expect(names(result)).toEqual([null, null, '甲2', '甲1']);
    const conflicting = calculateSeating(attendees, {
      ...layout,
      fixed: { '甲1': { row: 1, column: 4 }, '甲2': { row: 1, column: 1 } },
    });
    expect(conflicting.error).toContain('不同分块');
  });

  it('对坐优先人员可指定远近侧，双方主位都居中且左右分别按自身看', () => {
    const layout = options({ rule: 'opposed', rows: [3, 3], guestRow: 2, guestCount: 2 });
    const result = calculateSeating(people(4), layout);
    expect(names(result)).toEqual([null, '3', '4', '2', '1', null]);
    expect(numbers(result)).toEqual([6, 4, 5, 2, 1, 3]);
    const mirrored = calculateSeating(people(4), { ...layout, guestRow: 1, prioritySide: 'right' });
    expect(names(mirrored)).toEqual(['2', '1', null, null, '3', '4']);
    expect(mirrored.seats.find((seat) => seat.number === 1)).toMatchObject({ row: 1, column: 2, personId: '1' });
    const invalid = calculateSeating(people(4), { ...layout, fixed: { '1': { row: 1, column: 1 } } });
    expect(invalid.error).toContain('对侧');
  });

  it('没有客方时从主方中心开始编号，无论主方在远侧或近侧', () => {
    const layout = options({ rule: 'opposed', rows: [3, 3], guestCount: 0 });
    for (const guestRow of [1, 2] as const) {
      const result = calculateSeating(people(2), { ...layout, guestRow });
      expect(result.seats.find((seat) => seat.number === 1))
        .toMatchObject({ row: 3 - guestRow, column: 2, personId: '1' });
    }
  });

  it('识别无效配置、座位冲突和不真实的分块线', () => {
    const attendees = people(2);
    const conflict = { row: 1, column: 1 };
    expect(calculateSeating(attendees, options({ fixed: { '1': conflict, '2': conflict } })).error).toContain('重复');
    expect(calculateSeating(attendees, options({ fixed: { '1': { row: 3, column: 1 } } })).error).toContain('不存在');
    expect(calculateSeating(attendees, options({ rule: 'blocks', blockAfter: [5] })).error).toContain('分块线');
    expect(calculateSeating(attendees, options({ rule: 'opposed', rows: [3] })).error).toContain('各一排');
    expect(seatingOptionsSchema.safeParse(options({ rows: [0] })).success).toBe(false);
    expect(calculateSeating(attendees, options({ rows: Array(51).fill(200) })).error).toContain('10000');
  });
});
