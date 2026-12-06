from pathlib import Path

from docx import Document
from docx.oxml.ns import qn
from docx.shared import Pt


def write_sample(path: Path, edited: bool) -> None:
    document = Document()
    normal = document.styles['Normal']
    normal.font.name = 'Microsoft YaHei'
    normal.font.size = Pt(11)
    normal.element.get_or_add_rPr().rFonts.set(qn('w:eastAsia'), 'Microsoft YaHei')
    document.add_heading('基于视觉的火灾烟雾检测', 0)
    document.add_heading('摘要', 1)
    document.add_paragraph(
        '本文提出一种轻量化检测方法，用于识别监控画面中的早期烟雾。'
        if edited else
        '本文提出一种实时检测方法，用于识别监控画面中的烟雾。'
    )
    document.add_heading('1 实验方法', 1)
    document.add_paragraph('所有模型采用相同的训练集和测试集。')
    if edited:
        document.add_paragraph('新增评估：按烟雾面积分组，单独统计小目标召回率。')
    document.add_heading('2 结果与讨论', 1)
    document.add_paragraph('表 1 汇总测试集上的召回率。')
    table = document.add_table(rows=2, cols=2)
    table.style = 'Table Grid'
    rows = [('模型', '召回率'), ('改进模型', '89.2%' if edited else '87.5%')]
    for row, values in zip(table.rows, rows):
        for cell, value in zip(row.cells, values):
            cell.text = value
    document.add_paragraph('本文讨论仅限于样例数据。')
    document.save(path)


if __name__ == '__main__':
    folder = Path(__file__).resolve().parent
    write_sample(folder / '原稿.docx', edited=False)
    write_sample(folder / 'AI建议稿.docx', edited=True)
