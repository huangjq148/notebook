/**
 * 订单表格图（电脑端 / 移动端共用）。
 *
 * 只有一张最朴素的表格：白底、1px 灰网格、表头加粗、汇总行浅灰底、数值列右对齐。
 * 不做卡片、圆角、标题栏、页脚这些装饰——用户要的是能看清数字的表，
 * 两端各写一份只会让样式慢慢分叉，所以统一放这里。
 */

export const TABLE_HEADERS = ['品名', '日期', '单价', '数量', '其他费用', '含费用合计'];

type Cell = string | number;

export function drawTableImage(rows: Cell[][]): HTMLCanvasElement | null {
  if (!rows.length || !rows[0]?.length) {
    return null;
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const cellPadding = 16;
  const rowHeight = 34;
  const headerHeight = 38;
  const fontSize = 16;
  const fontFamily = '"PingFang SC", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif';

  const colCount = rows[0].length;
  ctx.font = `${fontSize}px ${fontFamily}`;

  // 按内容计算列宽
  const colWidths: number[] = [];
  for (let c = 0; c < colCount; c++) {
    let maxWidth = 0;
    rows.forEach((row) => {
      maxWidth = Math.max(maxWidth, ctx.measureText(String(row[c] ?? '')).width);
    });
    colWidths.push(Math.ceil(maxWidth) + cellPadding * 2);
  }
  colWidths[0] = Math.max(colWidths[0], 140);
  for (let c = 1; c < colCount; c++) {
    colWidths[c] = Math.max(colWidths[c], 96);
  }

  const tableWidth = colWidths.reduce((sum, width) => sum + width, 0);
  const tableHeight = headerHeight + (rows.length - 1) * rowHeight;

  // 高分屏下 2x 绘制保证清晰，数据量过大时降级为 1x 避免超出画布上限
  const scale = tableHeight * 2 > 15000 || tableWidth * 2 > 15000 ? 1 : 2;
  canvas.width = Math.ceil(tableWidth * scale);
  canvas.height = Math.ceil(tableHeight * scale);
  ctx.scale(scale, scale);

  // 背景
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, tableWidth, tableHeight);

  const drawRow = (rowY: number, rowH: number, row: Cell[], isHeader = false, isSummary = false) => {
    // 汇总行底色
    if (isSummary) {
      ctx.fillStyle = '#f5f5f5';
      ctx.fillRect(0, rowY, tableWidth, rowH);
    }

    ctx.textBaseline = 'middle';
    ctx.font = isHeader || isSummary ? `bold ${fontSize}px ${fontFamily}` : `${fontSize}px ${fontFamily}`;

    let x = 0;
    for (let c = 0; c < colCount; c++) {
      const text = String(row[c] ?? '');
      ctx.fillStyle = isHeader ? '#1f1f1f' : '#333333';
      if (c >= 2) {
        // 数值列右对齐
        ctx.textAlign = 'right';
        ctx.fillText(text, x + colWidths[c] - cellPadding, rowY + rowH / 2);
      } else {
        ctx.textAlign = 'left';
        ctx.fillText(text, x + cellPadding, rowY + rowH / 2);
      }
      x += colWidths[c];
    }

    // 边框：上边框 + 竖边框
    ctx.strokeStyle = '#d9d9d9';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, rowY);
    ctx.lineTo(tableWidth, rowY);
    x = 0;
    for (let c = 0; c <= colCount; c++) {
      ctx.moveTo(x, rowY);
      ctx.lineTo(x, rowY + rowH);
      if (c < colCount) x += colWidths[c];
    }
    ctx.stroke();
  };

  // 表头行
  drawRow(0, headerHeight, rows[0], true);

  // 数据行 + 汇总行
  let y = headerHeight;
  for (let r = 1; r < rows.length; r++) {
    drawRow(y, rowHeight, rows[r], false, r === rows.length - 1);
    y += rowHeight;
  }

  // 最底部边框
  ctx.strokeStyle = '#d9d9d9';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, tableHeight);
  ctx.lineTo(tableWidth, tableHeight);
  ctx.stroke();

  return canvas;
}
