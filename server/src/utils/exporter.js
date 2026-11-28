import ExcelJS from 'exceljs';

const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  // Neutralise spreadsheet formula injection and escape quotes
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/**
 * Stream rows as CSV or XLSX.
 * columns: [{ header: 'Name', key: 'full_name', width: 24 }]
 */
export async function sendExport(res, { format = 'csv', filename, sheetName = 'Report', columns, rows, title }) {
  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'PeopleSync';
    const ws = wb.addWorksheet(sheetName);
    ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width || 18 }));
    rows.forEach((r) => ws.addRow(columns.reduce((acc, c) => ({ ...acc, [c.key]: r[c.key] }), {})));
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
    header.alignment = { vertical: 'middle' };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    if (title) wb.title = title;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}.xlsx"`);
    await wb.xlsx.write(res);
    return res.end();
  }
  const lines = [columns.map((c) => csvCell(c.header)).join(',')];
  rows.forEach((r) => lines.push(columns.map((c) => csvCell(r[c.key])).join(',')));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.csv"`);
  return res.send(`﻿${lines.join('\n')}`);
}
