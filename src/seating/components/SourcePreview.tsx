import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Table2, X } from 'lucide-react';
import { columnName } from '../lib/roster';
import type { Person, SheetData } from '../lib/schema';

export function SourcePreview({ sheets, people }: { sheets: SheetData[]; people?: Person[] }) {
  const [name, setName] = useState(sheets[0]?.name);
  const sheet = sheets.find((item) => item.name === name) ?? sheets[0];
  if (!sheet) return null;

  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button type="button" className="secondary-btn source-preview-trigger">
          <Table2 size={16} aria-hidden="true" />
          查看原始表格和单元格坐标
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content seating-source-dialog">
          <Dialog.Title>原始表格和单元格坐标</Dialog.Title>
          <Dialog.Description>
            预览最多 30 行 × 60 列。姓名随名单更新，悬停在已修改的单元格上可查看原值。
          </Dialog.Description>
          <Dialog.Close className="dialog-close icon-button" aria-label="关闭表格预览">
            <X size={18} aria-hidden="true" />
          </Dialog.Close>
          <div className="source-preview-tools">
            <select aria-label="预览工作表" value={sheet.name} onChange={(event) => setName(event.target.value)}>
              {sheets.map((item) => (
                <option key={item.name}>{item.name}</option>
              ))}
            </select>
          </div>
          <SourceGrid key={sheet.name} sheet={sheet} people={people} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SourceGrid({ sheet, people }: { sheet: SheetData; people?: Person[] }) {
  if (!sheet.cells.length) return <div>此工作表没有可预览的单元格。</div>;

  const sourceRows = sheet.cells.map((cell) => cell.row);
  const sourceColumns = sheet.cells.map((cell) => cell.column);
  const minRow = Math.min(...sourceRows);
  const minColumn = Math.min(...sourceColumns);
  const rows = Array.from({ length: Math.min(30, Math.max(...sourceRows) - minRow + 1) }, (_, i) => minRow + i);
  const columns = Array.from({ length: Math.min(60, Math.max(...sourceColumns) - minColumn + 1) }, (_, i) => columnName(minColumn + i));
  const values = new Map(sheet.cells.map((cell) => [cell.address, cell.text]));
  const names = new Map(
    people?.filter((person) => person.sourceSheet === sheet.name)
      .map((person) => [person.sourceAddress, person.name]),
  );

  return (
    <div className="source-grid-scroll" role="region" aria-label={`${sheet.name} 单元格预览`} tabIndex={0}>
      <table className="source-grid">
        <thead>
          <tr>
            <th></th>
            {columns.map((column) => <th key={column} scope="col">{column}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row}>
              <th scope="row">{row}</th>
              {columns.map((column) => {
                const address = `${column}${row}`;
                const original = values.get(address) ?? '';
                const text = names.get(address) ?? original;
                const edited = text !== original;
                return (
                  <td key={column} className={edited ? 'source-name-edited' : undefined}
                    title={edited ? `${address}\n原值 ${original}` : address}>
                    {text}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
