import type { ArrayFormField, FormField } from "../../core/index.ts";
import { getAtPath, pathKey, type FormPath } from "../../engine/edit/formPath.ts";

export interface TableColumn {
  readonly field: FormField;
  readonly path: FormPath;
  readonly key: string;
  readonly label: string;
}

export function arrayFields(fields: readonly FormField[], path: FormPath = []): { field: ArrayFormField; path: FormPath }[] {
  return fields.flatMap((field) => field.kind === "array" ? [{ field, path: [...path, field.key] }]
    : field.kind === "object" ? arrayFields(field.fields, [...path, field.key]) : []);
}

/** Object groups become named columns. Arrays retain the existing row-detail editor. */
export function tableColumns(fields: readonly FormField[], path: FormPath = [], labels: readonly string[] = []): TableColumn[] {
  return fields.flatMap((field) => {
    const next = [...path, field.key], title = [...labels, field.label];
    if (field.kind === "object") return tableColumns(field.fields, next, title);
    return field.kind === "array" ? [] : [{ field, path: next, key: pathKey(next), label: title.join(" / ") }];
  });
}

export interface TableRow {
  readonly key: string;
  readonly label: string;
  readonly value: unknown;
}

function display(value: unknown): string {
  if (value === undefined || value === null) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export function matchTableRows<Row extends TableRow>(
  rows: readonly Row[],
  columns: readonly TableColumn[],
  search: string,
  filter: { column: TableColumn; query: string } | null,
  sort: { column: TableColumn; direction: number } | null,
  assetLabel?: (id: string) => string | null,
): readonly Row[] {
  const query = search.trim().toLocaleLowerCase();
  const needle = filter?.query.trim().toLocaleLowerCase() ?? "";
  const text = (row: Row, column: TableColumn) => {
    const value = getAtPath(row.value, column.path);
    const label = column.field.kind === "assetRef" && typeof value === "string" ? assetLabel?.(value) : null;
    return (label ? `${label} ${display(value)}` : display(value)).toLocaleLowerCase();
  };
  const shown = query || needle ? rows.filter(row =>
    (!query || row.label.toLocaleLowerCase().includes(query) || columns.some(column => text(row, column).includes(query))) &&
    (!filter || !needle || text(row, filter.column).includes(needle))) : rows;
  if (!sort) return shown;
  return [...shown].sort((a, b) => {
    const left = getAtPath(a.value, sort.column.path), right = getAtPath(b.value, sort.column.path);
    if (left == null || right == null) return Number(left == null) - Number(right == null);
    const diff = typeof left === "number" && typeof right === "number" ? left - right
      : text(a, sort.column).localeCompare(text(b, sort.column), undefined, { numeric: true });
    return diff * sort.direction;
  });
}
