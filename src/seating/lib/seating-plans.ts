import { z } from 'zod';
import { MAX_CELLS, MAX_COLUMNS, MAX_ROWS, type Person } from './schema';
import { seatingOptionsSchema } from './seat-order';

export const appliedSeatingSchema = z.object({
  options: seatingOptionsSchema,
  seats: z.array(z.object({
    row: z.number().int().min(1).max(MAX_ROWS),
    column: z.number().int().min(1).max(MAX_COLUMNS),
    number: z.number().int().positive(),
    personId: z.string().min(1).max(80),
  }).strict()).min(1).max(MAX_CELLS),
}).strict().refine(({ options, seats }) => (
  seats.every(({ row, column }) => column <= (options.rows[row - 1] ?? 0)) &&
  new Set(seats.map(({ row, column }) => `${row}:${column}`)).size === seats.length &&
  new Set(seats.map(({ number }) => number)).size === seats.length &&
  new Set(seats.map(({ personId }) => personId)).size === seats.length
));

export type AppliedSeating = z.infer<typeof appliedSeatingSchema>;
export type AssignedSeat = AppliedSeating['seats'][number];

export function getSeatingStatus(people: readonly Person[], layouts: Readonly<Record<string, AppliedSeating>>) {
  const members = new Map<string, Set<string>>();
  for (const person of people) {
    const ids = members.get(person.zoneId) ?? new Set<string>();
    ids.add(person.id);
    members.set(person.zoneId, ids);
  }
  const seats = new Map<string, AssignedSeat>();
  const staleZones = new Set<string>();
  for (const [zoneId, layout] of Object.entries(layouts)) {
    const ids = members.get(zoneId);
    if (ids?.size !== layout.seats.length || layout.seats.some((seat) => !ids.has(seat.personId))) {
      staleZones.add(zoneId);
      continue;
    }
    for (const seat of layout.seats) seats.set(seat.personId, seat);
  }
  return { seats, staleZones };
}
