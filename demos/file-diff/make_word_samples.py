from pathlib import Path

from docx import Document
from docx.oxml.ns import qn
from docx.shared import Inches, Pt


def write_sample(path: Path, edited: bool) -> None:
    document = Document()
    section = document.sections[0]
    section.left_margin = Inches(1.5 if edited else 1)
    section.right_margin = Inches(1.5 if edited else 1)
    section._sectPr.find(qn("w:cols")).set(qn("w:num"), "2" if edited else "1")
    normal = document.styles["Normal"]
    normal.font.name = "Microsoft YaHei"
    normal.element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    document.add_heading("基于视觉的火灾烟雾检测", 0)
    document.add_heading("摘要", 1)
    run = document.add_paragraph().add_run("本文对早期烟雾进行检测。")
    run.font.size = Pt(14 if edited else 11)
    run.bold = edited
    document.add_heading("1 实验方法", 1)
    document.add_paragraph("所有模型采用相同的训练集和测试集。")
    document.add_heading("2 结果与讨论", 1)
    table = document.add_table(rows=1, cols=2)
    table.style = "Table Grid"
    table.rows[0].cells[0].text = "模型"
    table.rows[0].cells[1].text = "召回率"
    rows = [("基准模型", "84.0%"), ("改进模型", "89.2%" if edited else "87.5%")]
    if edited:
        rows.append(("消融模型", "86.1%"))
    for name, recall in rows:
        cells = table.add_row().cells
        cells[0].text = name
        cells[1].text = recall
    if edited:
        document.add_page_break()
    document.add_heading("3 结论", 1)
    document.add_paragraph("以上数值为演示数据。")
    document.save(path)


if __name__ == "__main__":
    folder = Path(__file__).resolve().parent
    write_sample(folder / "版式原稿.docx", edited=False)
    write_sample(folder / "版式建议稿.docx", edited=True)
