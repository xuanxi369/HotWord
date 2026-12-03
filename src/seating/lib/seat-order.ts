import { z } from 'zod';
import { MAX_CELLS, MAX_COLUMNS, MAX_ROWS, type Person } from './schema';

export const MAX_SEATING_CAPACITY = 10_000;

export const seatCoordinateSchema = z.object({
  row: z.number().int().min(1).max(MAX_ROWS),
  column: z.number().int().min(1).max(MAX_COLUMNS),
}).strict();

const personIdSchema = z.string().min(1).max(72);

export const seatingOptionsSchema = z.object({
  rule: z.enum(['center', 'sequential', 'serpentine', 'blocks', 'opposed']),
  rows: z.array(seatCoordinateSchema.shape.column).min(1).max(MAX_ROWS),
  facing: z.enum(['toward-viewer', 'away-from-viewer']),
  prioritySide: z.enum(['left', 'right']),
  center: z.enum(['auto', 'single', 'aisle']),
  blockAfter: z.array(z.number().int().min(1).max(MAX_COLUMNS - 1)).max(MAX_COLUMNS - 1),
  guestRow: z.union([z.literal(1), z.literal(2)]),
  guestCount: z.number().int().min(0).max(MAX_CELLS),
  priorities: z.record(personIdSchema, z.number().int().min(1)),
  fixed: z.record(personIdSchema, seatCoordinateSchema),
}).strict();

export type SeatingOptions = z.infer<typeof seatingOptionsSchema>;
export type SeatCoordinate = z.infer<typeof seatCoordinateSchema>;
export type SeatPosition = SeatCoordinate & { number: number; personId?: string };
export type SeatingResult = { seats: SeatPosition[]; unseated: string[]; error?: string };

type Attendee = Pick<Person, 'id' | 'organization'>;

function columnsBetween(first: number, last: number) {
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => first + index);
}

function alternate(first: number[], second: number[]) {
  return Array.from({ length: Math.max(first.length, second.length) }, (_, i) =>
    [first[i], second[i]].filter((column) => column !== undefined),
  ).flat();
}

function centerOut(columns: number, preferRightOnScreen: boolean, center: SeatingOptions['center']) {
  const leftCount = Math.floor(columns / 2);
  const hasCentralSeat = columns % 2 === 1 && center !== 'aisle';
  const left = columnsBetween(1, leftCount).reverse();
  const right = columnsBetween(leftCount + (hasCentralSeat ? 2 : 1), columns);
  if (hasCentralSeat) {
    const alternating = preferRightOnScreen ? alternate(right, left) : alternate(left, right);
    return [leftCount + 1, ...alternating];
  }
  // With two central seats the second seat is on the preferred side of the first.
  return preferRightOnScreen ? alternate(left, right) : alternate(right, left);
}

function rowPath(row: number, columns: number[]) {
  return columns.map((column) => ({ row, column }));
}

function buildPaths(options: SeatingOptions, preferRightOnScreen: boolean): SeatCoordinate[][] {
  if (options.rule === 'blocks') {
    const boundaries = [0, ...options.blockAfter, Math.max(...options.rows)];
    const blocks = boundaries.slice(0, -1).map((edge, index) =>
      options.rows.flatMap((width, row) => {
        const columns = columnsBetween(edge + 1, Math.min(boundaries[index + 1], width));
        return rowPath(row + 1, preferRightOnScreen ? columns.reverse() : columns);
      }),
    );
    return preferRightOnScreen ? blocks.reverse() : blocks;
  }

  return options.rows.map((width, index) => {
    const row = index + 1;
    if (options.rule === 'opposed')
      return rowPath(row, centerOut(width, row === 1 ? options.prioritySide === 'left' : options.prioritySide === 'right', options.center));
    if (options.rule === 'center')
      return rowPath(row, centerOut(width, preferRightOnScreen, options.center));

    const columns = columnsBetween(1, width);
    const reversedRow = options.rule === 'serpentine' && row % 2 === 0;
    return rowPath(row, preferRightOnScreen !== reversedRow ? columns.reverse() : columns);
  });
}

function seatingError(options: SeatingOptions, peopleCount: number) {
  if (options.rows.reduce((sum, count) => sum + count, 0) > MAX_SEATING_CAPACITY)
    return '分区座位总数不能超过 ' + MAX_SEATING_CAPACITY + '。';
  if (options.rule === 'center' || options.rule === 'opposed') {
    if (options.center === 'single' && options.rows.some((count) => count % 2 === 0))
      return '单中心需要每排座位数为奇数，才有正中的实体座位。';
    if (options.center === 'aisle' && options.rows.some((count) => count < 2))
      return '中轴过道的两侧每排都需要可用座位。';
  }
  if (options.rule === 'blocks') {
    const widestRow = Math.max(...options.rows);
    if (!options.blockAfter.length || options.blockAfter.some((edge, i) =>
      edge >= widestRow || (i > 0 && edge <= options.blockAfter[i - 1])))
      return '请按从左到右的顺序填写分块列，分块线两侧都需有座位。';
  }
  if (options.rule === 'opposed') {
    if (options.rows.length !== 2) return '双方对坐需要远侧和近侧各一排座位。';
    if (options.guestCount > peopleCount) return '客方人数不能超过当前分区人数。';
  }
}

function orderedAttendees(people: readonly Attendee[], priorities: SeatingOptions['priorities']) {
  const ranks = new Map(Object.entries(priorities));
  return people.map((person, index) => ({
    person,
    index,
    priority: ranks.get(person.id) ?? Number.POSITIVE_INFINITY,
  })).sort((a, b) => a.priority - b.priority || a.index - b.index)
    .map(({ person }) => person);
}

function placePeople(people: readonly Attendee[], slots: SeatPosition[]) {
  const available = slots.filter((slot) => slot.personId === undefined);
  let index = 0;
  for (const person of people) {
    const slot = available[index++];
    if (!slot) break;
    slot.personId = person.id;
  }
}

function placeBlocks(people: readonly Attendee[], paths: SeatPosition[][], reservedGroups: Map<string, SeatPosition[]>) {
  const units = new Map<string, Attendee[]>();
  for (const person of people) {
    const organization = person.organization.trim();
    const key = organization ? 'unit:' + organization : 'person:' + person.id;
    const group = units.get(key);
    if (group) group.push(person);
    else units.set(key, [person]);
  }

  const free = new Map(paths.map((path) => [path, path.filter((slot) => slot.personId === undefined).reverse()]));
  const groups = [...units.entries()];
  // Reserve room for groups with fixed seats before placing other groups.
  const compareReservations = ([left]: [string, Attendee[]], [right]: [string, Attendee[]]) =>
    Number(reservedGroups.has(right)) - Number(reservedGroups.has(left));
  function planBlocks(orderedGroups: [string, Attendee[]][]) {
    const remaining = new Map(paths.map((path) => [path, free.get(path)!.length]));
    const assigned = new Map<string, SeatPosition[]>();
    for (const [key, group] of orderedGroups) {
      const reserved = reservedGroups.get(key);
      const candidates = reserved ? [reserved] : paths;
      let destination: SeatPosition[] | undefined;
      let fewestFree = Number.POSITIVE_INFINITY;
      for (const path of candidates) {
        const count = remaining.get(path)!;
        if (count >= group.length && count < fewestFree) {
          destination = path;
          fewestFree = count;
        }
      }
      if (!destination) continue;
      assigned.set(key, destination);
      remaining.set(destination, fewestFree - group.length);
    }
    return assigned;
  }

  function planTwoBlocksExactly() {
    const [first, second] = paths;
    const available = [free.get(first)!.length, free.get(second)!.length];
    const assigned = new Map<string, SeatPosition[]>();
    const flexible: [string, Attendee[]][] = [];
    let flexibleCount = 0;
    for (const [key, group] of groups) {
      const reserved = reservedGroups.get(key);
      if (reserved) {
        const block = reserved === first ? 0 : 1;
        available[block] -= group.length;
        if (available[block] < 0) return;
        assigned.set(key, reserved);
      } else {
        flexible.push([key, group]);
        flexibleCount += group.length;
      }
    }
    const minimum = Math.max(0, flexibleCount - available[1]);
    const maximum = Math.min(flexibleCount, available[0]);
    if (minimum > maximum) return;

    // Keep the first predecessor for each reachable total. The seat limit keeps group indices within Uint16.
    const predecessors = new Uint16Array(maximum + 1);
    let limit = 0;
    flexible.forEach(([, group], index) => {
      limit = Math.min(maximum, limit + group.length);
      for (let total = limit; total >= group.length; total--) {
        const previous = total - group.length;
        if (!predecessors[total] && (!previous || predecessors[previous]))
          predecessors[total] = index + 1;
      }
    });

    let total = maximum;
    while (total > minimum && !predecessors[total]) total--;
    if (total > 0 && !predecessors[total]) return;
    for (const [key] of flexible) assigned.set(key, second);
    while (total > 0) {
      const [key, group] = flexible[predecessors[total] - 1];
      assigned.set(key, first);
      total -= group.length;
    }
    return assigned;
  }

  let assigned = planBlocks([...groups].sort(compareReservations));
  if (assigned.size < groups.length) {
    // Try large groups first when early small groups fragment the available space.
    const packed = planBlocks([...groups].sort((a, b) => compareReservations(a, b) || b[1].length - a[1].length));
    if (packed.size === groups.length) assigned = packed;
    else if (paths.length === 2) assigned = planTwoBlocksExactly() ?? assigned;
  }
  for (const [key, group] of groups) {
    const path = assigned.get(key);
    if (!path) continue;
    const destination = free.get(path)!;
    for (const person of group)
      destination.pop()!.personId = person.id;
  }
}

const coordinateKey = ({ row, column }: SeatCoordinate) => row + ':' + column;

export function calculateSeating(people: readonly Attendee[], options: SeatingOptions): SeatingResult {
  const fail = (error: string): SeatingResult => ({ seats: [], unseated: people.map(({ id }) => id), error });
  const validated = seatingOptionsSchema.safeParse(options);
  if (!validated.success) return fail('请检查每排座位数、优先顺序和固定座位的填写格式。');
  const setupError = seatingError(options, people.length);
  if (setupError) return fail(setupError);
  if (new Set(people.map(({ id }) => id)).size !== people.length) return fail('分区名单中存在重复的人员标识。');

  const preferRightOnScreen = (options.prioritySide === 'right') !== (options.facing === 'toward-viewer');
  const coordinates = buildPaths(options, preferRightOnScreen);
  const leadingRow = options.guestCount > 0 ? options.guestRow : 3 - options.guestRow;
  if (options.rule === 'opposed' && leadingRow === 2) coordinates.reverse();
  let number = 0;
  const paths: SeatPosition[][] = coordinates
    .map((path) => path.map((coordinate) => ({ ...coordinate, number: ++number })));
  const attendees = orderedAttendees(people, options.priorities);
  const guests = options.rule === 'opposed' ? new Set(attendees.slice(0, options.guestCount).map(({ id }) => id)) : undefined;
  const byCoordinate = new Map(paths.flatMap((path) =>
    path.map((seat) => [coordinateKey(seat), { seat, path }] as const),
  ));
  const fixedByPerson = new Map(Object.entries(options.fixed));
  const reservedGroups = new Map<string, SeatPosition[]>();
  const remaining: Attendee[] = [];

  for (const person of attendees) {
    const fixed = fixedByPerson.get(person.id);
    if (!fixed) {
      remaining.push(person);
      continue;
    }
    const target = byCoordinate.get(coordinateKey(fixed));
    const location = '第 ' + fixed.row + ' 排第 ' + fixed.column + ' 座';
    if (!target) return fail('固定座位超出本区布局，' + location + '不存在。');
    if (target.seat.personId !== undefined) return fail(location + '被重复指定为固定座位。');
    if (guests && guests.has(person.id) !== (fixed.row === options.guestRow))
      return fail(location + '位于该人员所属一方的对侧。');

    const organization = person.organization.trim();
    if (options.rule === 'blocks' && organization) {
      const key = 'unit:' + organization;
      const previous = reservedGroups.get(key);
      if (previous && previous !== target.path) return fail('同一单位的固定座位分散在不同分块。');
      reservedGroups.set(key, target.path);
    }
    target.seat.personId = person.id;
  }

  if (options.rule === 'blocks') placeBlocks(remaining, paths, reservedGroups);
  else if (guests) {
    for (const path of paths) {
      const guestSide = path[0].row === options.guestRow;
      placePeople(remaining.filter((person) => guests.has(person.id) === guestSide), path);
    }
  } else placePeople(remaining, paths.flat());

  const seats = paths.flat().sort((a, b) => a.row - b.row || a.column - b.column);
  const placed = new Set(seats.map((seat) => seat.personId));
  return { seats, unseated: attendees.filter(({ id }) => !placed.has(id)).map(({ id }) => id) };
}
