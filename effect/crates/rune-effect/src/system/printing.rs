use rune::{PageOrientation, PaperSize, PrintError, PrintJob, PrintMargins, PrintOptions, PrintOutcome, PrintPage, PrintSource};
use rune_effect_js::Data;

use super::{Failure, bytes, flag, list, number, text};
use crate::protocol::Call as Op;

fn failure(e: PrintError) -> Failure {
    match e {
        PrintError::Unsupported => Failure::Unsupported("this platform can't print that".into()),
        PrintError::Invalid(m) | PrintError::Failed(m) => Failure::Failed(m),
    }
}

/// `jobName`, `orientation` (`portrait`, `landscape`), `paper` (`letter`, `a4`, `legal`, or
/// `paperWidth` and `paperHeight` in points), `margin` (points on every side) or `margins`
/// (`{ top, right, bottom, left }`), `copies` and `dialog`.
fn options(args: &Data) -> PrintOptions {
    let mut o = PrintOptions::new();
    if let Some(name) = text(args, "jobName") {
        o = o.job_name(name);
    }
    if text(args, "orientation") == Some("landscape") {
        o = o.orientation(PageOrientation::Landscape);
    }
    let paper = match (text(args, "paper"), number(args, "paperWidth"), number(args, "paperHeight")) {
        (Some("a4"), ..) => PaperSize::A4,
        (Some("legal"), ..) => PaperSize::Legal,
        (_, Some(w), Some(h)) => PaperSize::Custom { width_pt: w as f32, height_pt: h as f32 },
        _ => PaperSize::Letter,
    };
    o = o.paper_size(paper);
    if let Some(m) = number(args, "margin") {
        o = o.margins(PrintMargins::uniform(m as f32));
    } else if let Some(m) = args.get("margins").filter(|m| matches!(m, Data::Map(_))) {
        let side = |k: &str| number(m, k).unwrap_or(36.0) as f32;
        o = o.margins(PrintMargins::new(side("top"), side("right"), side("bottom"), side("left")));
    }
    if let Some(copies) = number(args, "copies") {
        o = o.copies(copies.max(1.0) as u32);
    }
    if let Some(dialog) = flag(args, "dialog") {
        o = o.show_dialog(dialog);
    }
    o
}

/// A raster page: `{ width, height, rgba }`, straight-alpha sRGB pixels from the top row.
fn page(p: &Data) -> Result<PrintPage, Failure> {
    let (Some(w), Some(h), Some(rgba)) = (number(p, "width"), number(p, "height"), bytes(p, "rgba")) else {
        return Err(Failure::Failed("a page is `{ width, height, rgba }`".into()));
    };
    PrintPage::from_rgba(w as u32, h as u32, rgba).map_err(failure)
}

/// `{ pdf }` (bytes), `{ html }` or `{ pages }`.
fn source(args: &Data) -> Result<PrintSource, Failure> {
    if let Some(pdf) = bytes(args, "pdf") {
        return Ok(PrintSource::Pdf(pdf));
    }
    if let Some(html) = text(args, "html") {
        return Ok(PrintSource::Html(html.to_owned()));
    }
    let pages = list(args, "pages").iter().map(page).collect::<Result<Vec<_>, _>>()?;
    Ok(PrintSource::RasterPages(pages))
}

/// `print` shows the system's print dialog (it blocks, as a message dialog does) and answers
/// `submitted` or `cancelled`; `printPdf` makes a PDF of raster pages.
pub(crate) fn call(op: Op, args: &Data) -> Result<Data, Failure> {
    let job = PrintJob::new(source(args)?).options(options(args));
    if op == Op::PrintPdf {
        return job.to_pdf().map(|pdf| Data::Bytes(pdf.into())).map_err(failure);
    }
    match job.print().map_err(failure)? {
        PrintOutcome::Submitted => Ok(Data::str("submitted")),
        PrintOutcome::Cancelled => Ok(Data::str("cancelled")),
        PrintOutcome::Unsupported => Err(Failure::Unsupported("printing is unavailable here".into())),
    }
}
