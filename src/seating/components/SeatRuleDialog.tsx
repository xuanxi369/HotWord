import * as Dialog from '@radix-ui/react-dialog';
import { ArrowUp, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import type { Person } from '../lib/schema';
import { calculateSeating, type SeatingOptions, type SeatingResult } from '../lib/seat-order';
import '../seat-rules.css';

const rules = {
  center: { label: '居中扩散', description: '每排从中心向两侧交替，前排排满后再排下一排。' },
  sequential: { label: '顺排（Z 形）', description: '每排都从指定一侧起排。' },
  serpentine: { label: '蛇形（S 形）', description: '首排从指定一侧起排，下一排折返。' },
  blocks: { label: '分区块状', description: '同一单位尽量排在同一个区块，块内从前往后。' },
  opposed: { label: '双方对坐', description: '主客各坐一侧，双方主谈居中，随行人员向两边排开。' },
} as const;

type Zone = { id: string; label: string; rows: number | null; columns: number | null };
type ManualSeat = { priority: string; row: string; column: string };
type LayoutDraft = Omit<SeatingOptions, 'rows' | 'blockAfter' | 'guestCount' | 'priorities' | 'fixed'> & {
  rowMode: 'uniform' | 'custom';
  rowCount: string;
  rowSize: string;
  rowSizes: string;
  blockAfter: string;
  guestCount: string;
  manual: Record<string, ManualSeat>;
};

const emptyManual: ManualSeat = { priority: '', row: '', column: '' };
const previewPageSize = 8;
const numberList = (value: string) => value.trim().split(/[\s,，、;；]+/u).filter(Boolean).map(Number);
const validInteger = (value: number, max: number) => Number.isSafeInteger(value) && value > 0 && value <= max;

function createDraft(zone: Zone, people: Person[], initial?: SeatingOptions): LayoutDraft {
  const rows = initial?.rows;
  const uniform = !rows || rows.every((size) => size === rows[0]);
  const manual: Record<string, ManualSeat> = {};
  for (const person of people) {
    const priority = initial?.priorities[person.id];
    const fixed = initial?.fixed[person.id];
    if (priority !== undefined || fixed) {
      manual[person.id] = {
        priority: priority?.toString() ?? '',
        row: fixed?.row.toString() ?? '',
        column: fixed?.column.toString() ?? '',
      };
    }
  }
  const rowSize = rows?.[0] ?? zone.columns;
  return {
    rule: initial?.rule ?? 'center',
    facing: initial?.facing ?? 'away-from-viewer',
    prioritySide: initial?.prioritySide ?? 'left',
    center: initial?.center ?? 'auto',
    guestRow: initial?.guestRow ?? 1,
    rowMode: uniform ? 'uniform' : 'custom',
    rowCount: (rows?.length ?? zone.rows)?.toString() ?? '',
    rowSize: rowSize?.toString() ?? '',
    rowSizes: rows?.join('，') ?? '',
    blockAfter: initial?.blockAfter.join('，') ?? '',
    guestCount: initial?.guestCount ? String(initial.guestCount) : '',
    manual,
  };
}

function resolveOptions(
  draft: LayoutDraft,
  people: Person[],
): { options: SeatingOptions; error?: never } | { options?: never; error: string } {
  const opposed = draft.rule === 'opposed';
  const rowCount = opposed ? 2 : Number(draft.rowCount);
  const rowSize = Number(draft.rowSize);
  const rows = draft.rowMode === 'custom'
    ? numberList(draft.rowSizes)
    : validInteger(rowCount, 1000) && validInteger(rowSize, 200)
      ? Array<number>(rowCount).fill(rowSize)
      : [];
  if (!rows.length || rows.length > 1000 || rows.some((size) => !validInteger(size, 200))) {
    return { error: '请填写实际排数和座数。最多 1000 排，每排 1–200 座。' };
  }
  if (opposed && rows.length !== 2) return { error: '双方对坐需要填写远侧和近侧的两排座数。' };

  const guestCount = opposed ? Number(draft.guestCount) : 0;
  if (opposed && !validInteger(guestCount, people.length - 1)) {
    return { error: people.length < 2 ? '双方对坐至少需要两位人员。' : '请填写客方人数，并为主方保留至少一位。' };
  }
  const blockAfter = draft.rule === 'blocks' ? numberList(draft.blockAfter) : [];
  if (draft.rule === 'blocks' && (!blockAfter.length || blockAfter.some((column) => !validInteger(column, 199)))) {
    return { error: '请填写区块分隔所在的列。' };
  }

  const priorities: SeatingOptions['priorities'] = {};
  const fixed: SeatingOptions['fixed'] = {};
  for (const person of people) {
    const edit = draft.manual[person.id];
    if (!edit) continue;
    const priority = Number(edit.priority);
    if (edit.priority && !validInteger(priority, Number.MAX_SAFE_INTEGER)) {
      return { error: '请为 ' + (person.name || person.sourceAddress) + ' 填写正整数优先级。' };
    }
    if (edit.priority) priorities[person.id] = priority;
    if (!edit.row && !edit.column) continue;
    const row = Number(edit.row);
    const column = Number(edit.column);
    if (!validInteger(row, 1000) || !validInteger(column, 200)) {
      return { error: '请同时填写 ' + (person.name || person.sourceAddress) + ' 的固定排号和座号。' };
    }
    fixed[person.id] = { row, column };
  }
  return {
    options: {
      rule: draft.rule,
      rows,
      facing: draft.facing,
      prioritySide: draft.prioritySide,
      center: draft.center,
      blockAfter,
      guestRow: draft.guestRow,
      guestCount,
      priorities,
      fixed,
    },
  };
}

function ManualSeating({
  people, edits, onEdit,
}: {
  people: Person[];
  edits: LayoutDraft['manual'];
  onEdit: (personId: string, value: ManualSeat) => void;
}) {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const query = search.trim().toLowerCase();
  const matches = people.filter((person) =>
    [person.name, person.organization, person.sourceSheet, person.sourceAddress]
      .some((text) => text.toLowerCase().includes(query)));
  const selected = matches.find((person) => person.id === selectedId) ?? matches[0];
  const edit = selected ? edits[selected.id] ?? emptyManual : emptyManual;
  const count = Object.keys(edits).length;

  return (
    <details className="seat-rule-manual">
      <summary>人员优先级与固定座位{count > 0 && <span>{count} 人已设置</span>}</summary>
      <p>优先级数字越小越靠前，同值和留空按名单顺序。主持人或需靠过道的嘉宾可填写固定位置。</p>
      <div className="seat-rule-fields">
        <label>搜索人员
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
            placeholder="姓名、单位或原表位置" />
        </label>
        <label>选择人员
          <select value={selected?.id ?? ''} onChange={(event) => setSelectedId(event.target.value)} disabled={!selected}>
            {!selected && <option value="">无匹配人员</option>}
            {matches.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name || '姓名待核对'} · {person.sourceSheet}!{person.sourceAddress}
              </option>
            ))}
          </select>
        </label>
      </div>
      {selected && (
        <>
          <div className="seat-rule-fields seat-rule-fields-three">
            <label>优先级
              <input type="number" min={1} step={1} value={edit.priority} placeholder="留空"
                onChange={(event) => onEdit(selected.id, { ...edit, priority: event.target.value })} />
            </label>
            <label>固定排号
              <input type="number" min={1} max={1000} step={1} value={edit.row} placeholder="留空"
                onChange={(event) => onEdit(selected.id, { ...edit, row: event.target.value })} />
            </label>
            <label>固定图面列
              <input type="number" min={1} max={200} step={1} value={edit.column} placeholder="留空"
                onChange={(event) => onEdit(selected.id, { ...edit, column: event.target.value })} />
            </label>
          </div>
          {edits[selected.id] && (
            <button type="button" className="seat-rule-clear" onClick={() => onEdit(selected.id, emptyManual)}>
              清除该人员设置
            </button>
          )}
        </>
      )}
    </details>
  );
}

function SeatingPreview({ options, result, people }: {
  options: SeatingOptions;
  result: SeatingResult;
  people: Person[];
}) {
  const [page, setPage] = useState(0);
  const personById = new Map(people.map((person) => [person.id, person]));
  const seatsByRow = new Map<number, SeatingResult['seats']>();
  const opposed = options.rule === 'opposed';
  const lastPage = Math.max(0, Math.ceil(options.rows.length / previewPageSize) - 1);
  const currentPage = Math.min(page, lastPage);
  const firstRow = currentPage * previewPageSize + 1;
  const lastRow = Math.min(options.rows.length, firstRow + previewPageSize - 1);
  for (const seat of result.seats) {
    if (seat.row < firstRow || seat.row > lastRow) continue;
    const row = seatsByRow.get(seat.row) ?? [];
    row.push(seat);
    seatsByRow.set(seat.row, row);
  }

  return (
    <>
      {result.seats.length > 0 && (
        <>
          <div className="seat-rule-guide">
            <span>图左</span>
            <strong>{opposed ? '远侧' : '区前'}</strong>
            <span>图右</span>
          </div>
          <div className="seat-rule-map" role="region" aria-label="分区座位图" tabIndex={0}>
            <div className={'seat-rule-map-inner' + (options.rule === 'blocks' ? ' seat-rule-map-blocks' : '')}>
              {Array.from(seatsByRow.entries()).sort(([left], [right]) => left - right).map(([row, seats]) => {
                const label = opposed ? (row === options.guestRow ? '客方' : '主方') : '第 ' + row + ' 排';
                const aisleAfter = options.rule === 'blocks'
                  ? options.blockAfter
                  : (options.rule === 'center' || opposed) && options.center === 'aisle'
                    ? [Math.floor(options.rows[row - 1] / 2)]
                    : [];
                return (
                  <div key={row} className="seat-rule-preview-row">
                    <h4>{label}</h4>
                    <div className="seat-rule-preview-seats" role="list" aria-label={label}>
                      {seats.sort((left, right) => left.column - right.column).map((seat) => {
                        const person = seat.personId ? personById.get(seat.personId) : undefined;
                        const name = person ? person.name || '姓名待核对' : '空座';
                        const aisle = aisleAfter.includes(seat.column - 1);
                        return (
                          <div className={'seat-rule-preview-seat' + (person ? '' : ' seat-rule-vacant') + (aisle ? ' seat-rule-aisle' : '')}
                            key={seat.column} role="listitem"
                            title={'第 ' + row + ' 排，第 ' + seat.column + ' 列，' + name}>
                            <span>{seat.number} 号</span>
                            <strong>{name}</strong>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="seat-rule-map-footer">
            <span><ArrowUp size={14} aria-hidden="true" /> 从{opposed ? '近侧' : '区后'}向{opposed ? '远侧' : '区前'}看</span>
            {lastPage > 0 && (
              <div className="seat-rule-pages">
                <button type="button" className="icon-button" aria-label="前几排" disabled={currentPage === 0}
                  onClick={() => setPage(currentPage - 1)}><ChevronLeft size={17} aria-hidden="true" /></button>
                <span>第 {firstRow}–{lastRow} 排</span>
                <button type="button" className="icon-button" aria-label="后几排" disabled={currentPage === lastPage}
                  onClick={() => setPage(currentPage + 1)}><ChevronRight size={17} aria-hidden="true" /></button>
              </div>
            )}
          </div>
        </>
      )}
      {!!result.unseated.length && (
        <details className="seat-rule-unseated" open>
          <summary>未安排 {result.unseated.length} 人</summary>
          <ul>
            {result.unseated.map((id) => {
              const person = personById.get(id);
              return person && <li key={id}>{person.name || '姓名待核对'} · {person.sourceSheet}!{person.sourceAddress}</li>;
            })}
          </ul>
        </details>
      )}
    </>
  );
}

export function SeatRuleDialog({
  zone, people, initial, onApply, onClose,
}: {
  zone: Zone;
  people: Person[];
  initial?: SeatingOptions;
  onApply: (options: SeatingOptions) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(() => createDraft(zone, people, initial));
  const ruleGroup = useId();
  const returnFocus = useRef<HTMLElement | null>(null);
  const resolved = useMemo(() => resolveOptions(draft, people), [draft, people]);
  const options = resolved.options;
  const result = useMemo(() => options ? calculateSeating(people, options) : undefined, [people, options]);
  const error = resolved.error ?? result?.error;
  const canApply = options && result && !error && !result.unseated.length && people.length > 0;
  const opposed = draft.rule === 'opposed';
  const centerRule = draft.rule === 'center' || opposed;
  const towardViewer = draft.facing === 'toward-viewer';

  function change<K extends keyof LayoutDraft>(key: K, value: LayoutDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function changeRowMode(rowMode: LayoutDraft['rowMode']) {
    setDraft((current) => {
      if (rowMode === 'uniform' || current.rowSizes) return { ...current, rowMode };
      const count = current.rule === 'opposed' ? 2 : Number(current.rowCount);
      const size = Number(current.rowSize);
      const rowSizes = validInteger(count, 1000) && validInteger(size, 200)
        ? Array<number>(count).fill(size).join('，') : '';
      return { ...current, rowMode, rowSizes };
    });
  }

  function editManual(personId: string, value: ManualSeat) {
    setDraft((current) => {
      const manual = { ...current.manual };
      if (value.priority || value.row || value.column) manual[personId] = value;
      else delete manual[personId];
      return { ...current, manual };
    });
  }

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content seat-rule-dialog"
          onOpenAutoFocus={() => {
            returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (returnFocus.current?.isConnected) returnFocus.current.focus();
          }}>
          <header className="seat-rule-header">
            <Dialog.Title>{zone.label} · 规则排座</Dialog.Title>
            <Dialog.Description>按当前分区的 {people.length} 人排座，核对预览后应用。</Dialog.Description>
            <Dialog.Close className="dialog-close icon-button" aria-label="关闭排座规则">
              <X size={18} aria-hidden="true" />
            </Dialog.Close>
          </header>
          <div className="seat-rule-body">
            <div className="seat-rule-settings">
              <fieldset className="seat-rule-methods">
                <legend>排座方式</legend>
                <div>
                  {Object.entries(rules).map(([rule, { label }]) => (
                    <label key={rule}>
                      <input className="sr-only" type="radio" name={ruleGroup} value={rule}
                        checked={draft.rule === rule} onChange={() => change('rule', rule as LayoutDraft['rule'])} />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
                <p>{rules[draft.rule].description}</p>
              </fieldset>
              <fieldset className="seat-rule-layout">
                <legend>座位布局</legend>
                <div className="seat-rule-fields">
                  <label>排数与座数
                    <select value={draft.rowMode} onChange={(event) => changeRowMode(event.target.value as LayoutDraft['rowMode'])}>
                      <option value="uniform">每排座数相同</option>
                      <option value="custom">逐排设置座数</option>
                    </select>
                  </label>
                  {draft.rowMode === 'custom' ? (
                    <label>{opposed ? '远侧、近侧座数' : '各排座数（从前到后）'}
                      <input value={draft.rowSizes} placeholder={opposed ? '6，6' : '8，10，10'}
                        onChange={(event) => change('rowSizes', event.target.value)} />
                    </label>
                  ) : (
                    <div className="seat-rule-fields">
                      {!opposed && (
                        <label>排数
                          <input type="number" min={1} max={1000} step={1} value={draft.rowCount}
                            onChange={(event) => change('rowCount', event.target.value)} />
                        </label>
                      )}
                      <label>{opposed ? '每侧座数' : '每排座数'}
                        <input type="number" min={1} max={200} step={1} value={draft.rowSize}
                          onChange={(event) => change('rowSize', event.target.value)} />
                      </label>
                    </div>
                  )}
                </div>
              </fieldset>
              <div className="seat-rule-fields">
                {!opposed && (
                  <label>人员面向
                    <select value={draft.facing} onChange={(event) => change('facing', event.target.value as LayoutDraft['facing'])}>
                      <option value="away-from-viewer">面向区前（台下嘉宾席）</option>
                      <option value="toward-viewer">面向区后（主席台）</option>
                    </select>
                  </label>
                )}
                <label>{centerRule ? '落座者优先侧' : '落座者起排侧'}
                  <select value={draft.prioritySide}
                    onChange={(event) => change('prioritySide', event.target.value as LayoutDraft['prioritySide'])}>
                    <option value="left">{centerRule ? '先左后右（国内会议）' : '从左手边起排'}</option>
                    <option value="right">{centerRule ? '先右后左（涉外会议）' : '从右手边起排'}</option>
                  </select>
                </label>
                {centerRule && (
                  <label>中心形式
                    <select value={draft.center} onChange={(event) => change('center', event.target.value as LayoutDraft['center'])}>
                      <option value="auto">自动（奇数单中心，偶数双中心）</option>
                      <option value="single">单中心（每排为奇数座）</option>
                      <option value="aisle">中轴过道（两侧内缘起排）</option>
                    </select>
                  </label>
                )}
                {draft.rule === 'blocks' && (
                  <label>在图面第几列后分块
                    <input value={draft.blockAfter} placeholder="例如 4，8"
                      onChange={(event) => change('blockAfter', event.target.value)} />
                  </label>
                )}
                {opposed && (
                  <>
                    <label>客方位置
                      <select value={draft.guestRow} onChange={(event) => change('guestRow', event.target.value === '1' ? 1 : 2)}>
                        <option value={1}>图上方远侧 · 面向观看者</option>
                        <option value={2}>图下方近侧 · 背向观看者</option>
                      </select>
                    </label>
                    <label>排序后前几位为客方
                      <input type="number" min={1} max={Math.max(1, people.length - 1)} step={1} value={draft.guestCount}
                        onChange={(event) => change('guestCount', event.target.value)} />
                    </label>
                  </>
                )}
              </div>
              {!opposed && <p className="seat-rule-hint">落座者左手对应{towardViewer ? '图右' : '图左'}，右手对应{towardViewer ? '图左' : '图右'}。</p>}
              {opposed && <p className="seat-rule-hint">请按门或主背景确定客方侧，其余人员为主方。</p>}
              {centerRule && draft.center === 'single' &&
                <p className="seat-rule-hint">偶数人采用单中心时，请填写实际奇数座位数，多出的座位会留空。</p>}
              <ManualSeating people={people} edits={draft.manual} onEdit={editManual} />
            </div>
            <section className="seat-rule-preview" aria-label="排座预览">
              <div className="seat-rule-preview-title">
                <h3>排座预览</h3>
                {!!result?.seats.length && (
                  <span>{people.length - result.unseated.length} / {people.length} 人 · {result.seats.length} 席</span>
                )}
              </div>
              {error && <p className="seat-rule-error" role="status">{error}</p>}
              {options && result && <SeatingPreview key={options.rule} options={options} result={result} people={people} />}
            </section>
          </div>
          <footer className="seat-rule-footer">
            <Dialog.Close className="button secondary">取消</Dialog.Close>
            <button type="button" className="button primary" disabled={!canApply}
              onClick={() => { if (canApply) onApply(options); }}>应用排座</button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
