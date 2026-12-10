"""Convert a PDF to one editable DOCX with PP-StructureV3."""

import os
import sys
from pathlib import Path


def create_pipeline():
    from paddleocr import PPStructureV3
    from paddlex.inference import load_pipeline_config

    config = load_pipeline_config("PP-StructureV3")
    config["batch_size"] = 1
    table = load_pipeline_config("table_recognition")
    table["use_doc_preprocessor"] = False
    table["use_layout_detection"] = False
    table["use_ocr_model"] = False
    table["SubPipelines"]["GeneralOCR"] = config["SubPipelines"]["GeneralOCR"]
    config["SubPipelines"]["TableRecognition"] = table
    models = os.environ.get("EIAGENT_OCR_MODELS")

    def model_dir(name):
        return str(Path(models) / name) if models else None

    table_model = table["SubModules"]["TableStructureRecognition"]
    table_model["model_dir"] = model_dir(table_model["model_name"])
    return PPStructureV3(
        paddlex_config=config,
        device="cpu",
        cpu_threads=4,
        enable_mkldnn=False,
        layout_detection_model_name="PP-DocLayout-M",
        layout_detection_model_dir=model_dir("PP-DocLayout-M"),
        text_detection_model_name="PP-OCRv5_mobile_det",
        text_detection_model_dir=model_dir("PP-OCRv5_mobile_det"),
        text_recognition_model_name="PP-OCRv5_mobile_rec",
        text_recognition_model_dir=model_dir("PP-OCRv5_mobile_rec"),
        textline_orientation_model_dir=model_dir("PP-LCNet_x1_0_textline_ori"),
        table_classification_model_dir=model_dir("PP-LCNet_x1_0_table_cls"),
        layout_threshold=0.5,
        layout_merge_bboxes_mode="union",
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=True,
        use_formula_recognition=False,
        use_region_detection=False,
    )


def convert(source, destination):
    from docx import Document
    from docxcompose.composer import Composer
    from pypdfium2 import PdfDocument

    with PdfDocument(str(source)) as pdf:
        total = len(pdf)

    pipeline = create_pipeline()
    print(f"EIAGENT_PAGE 0 {total}", flush=True)
    composer = None
    for number, result in enumerate(pipeline.predict_iter(str(source), use_ocr_results_with_table_cells=False), 1):
        page_directory = destination.parent / f"page-{number}"
        page_directory.mkdir()
        result.save_to_word(str(page_directory))
        page = Document(next(page_directory.glob("*.docx")))
        if composer is None:
            composer = Composer(page)
        else:
            composer.doc.add_page_break()
            composer.append(page)
        print(f"EIAGENT_PAGE {number} {total}", flush=True)
    if composer is None:
        raise ValueError("PaddleOCR returned no pages")
    composer.save(str(destination))


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--prepare"]:
            create_pipeline().close()
        else:
            source, destination = sys.argv[1:]
            convert(Path(source), Path(destination))
    except ModuleNotFoundError:
        raise SystemExit(3)
