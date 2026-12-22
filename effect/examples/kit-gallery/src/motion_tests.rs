//! Rune's motion gate over what the kit animates: every frame of each change is recorded, and a jump,
//! a flash or a one-pixel shake of what should hold still is a finding.

use rune::motion_gate::{self, AllowRow, Job, Run};
use rune_effect::EffectUi;

use super::tests::runtime;

type Act = (&'static str, fn(&mut rune::Runtime<EffectUi>));

/// The gallery on `page`, then each of `acts` with time to land.
fn scenario(page: &'static str, acts: &'static [Act]) -> Job {
    Box::new(move || {
        let mut rt = runtime();
        super::tests::tap(&mut rt, page);
        rt.pointer_move(1.0, 1.0);
        let mut run = Run::new(rt, 120.0);
        run.idle(1.0);
        run.step();
        for (what, act) in acts {
            run.act(what, act);
            run.play(1.0);
        }
        run.rec
    })
}

macro_rules! tap {
    ($key:literal) => {
        ($key, |rt| Run::tap(rt, $key))
    };
}

#[test]
fn nothing_jumps_flashes_or_shakes() {
    motion_gate::gate_rows(
        vec![
            ("tabs".into(), scenario("tabs-tab-general", &[tap!("tabs-tab-audio"), tap!("tabs-tab-about"), tap!("tabs-tab-general")])),
            ("switch and checkbox".into(), scenario("tabs-tab-general", &[tap!("notify"), tap!("agree"), tap!("size-large"), tap!("notify"), tap!("agree")])),
            ("accordion".into(), scenario("tabs-tab-groups", &[tap!("faq-returns"), tap!("faq-returns"), tap!("faq-shipping"), tap!("faq-shipping")])),
            ("collapsible".into(), scenario("tabs-tab-about", &[tap!("more-trigger"), tap!("more-trigger")])),
            ("dialog".into(), scenario("tabs-tab-general", &[tap!("save"), tap!("cancel")])),
            ("popover".into(), scenario("tabs-tab-general", &[tap!("info-trigger"), tap!("info-close")])),
            ("select".into(), scenario("tabs-tab-pickers", &[tap!("theme"), tap!("theme-list-dark")])),
            ("menu".into(), scenario("tabs-tab-menus", &[tap!("actions"), tap!("duplicate")])),
            ("drawer".into(), scenario("tabs-tab-menus", &[tap!("drawer-trigger"), tap!("drawer-close")])),
        ],
        &[
            AllowRow::new("pop-out", "tabs-panel-", "tabs", "a page is gone before the next one is legible: two in one place can't be read").max(3),
            AllowRow::new("ink-overlap", "size-large", "dialog", "a dialog fades in over the page it dims").max(2),
            AllowRow::new("ink-overlap", "", "menu", "a menu fades in over the page").max(2),
            AllowRow::new("ink-overlap", "menus-status", "drawer", "a drawer slides over the page it dims").max(2),
            AllowRow::new("text-swap", "theme", "select", "what was picked is written at once").max(2),
            AllowRow::new("text-swap", "menus-status", "menu", "what was picked is written at once").max(1),
        ],
    );
}
