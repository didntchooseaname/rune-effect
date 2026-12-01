use fixed_decimal::Decimal;
use icu_decimal::DecimalFormatter;
use icu_experimental::dimension::provider::units::categorized_display_names::{
    UnitsNamesAreaCoreV1, UnitsNamesAreaExtendedV1, UnitsNamesDurationCoreV1, UnitsNamesDurationExtendedV1,
    UnitsNamesDurationOutlierV1, UnitsNamesLengthCoreV1, UnitsNamesLengthExtendedV1, UnitsNamesMassCoreV1,
    UnitsNamesMassExtendedV1, UnitsNamesVolumeCoreV1, UnitsNamesVolumeExtendedV1,
};
use icu_experimental::dimension::provider::units::display_names::UnitsDisplayNames;
use icu_locale_core::{DataLocale, Locale};
use icu_plurals::{PluralOperands, PluralRules, PluralRulesPreferences};
use icu_provider::marker::ErasedMarker;
use icu_provider::prelude::*;

use super::parts::Sink;
use super::{Error, data_error, range};

type Names = DataPayload<ErasedMarker<UnitsDisplayNames<'static>>>;
type Load = fn(DataRequest<'_>) -> Option<(Names, bool)>;

fn load<M>(req: DataRequest<'_>) -> Option<(Names, bool)>
where
    M: DataMarker<DataStruct = UnitsDisplayNames<'static>>,
    icu_experimental::provider::Baked: DataProvider<M>,
{
    let response = icu_experimental::provider::Baked.load(req).ok()?;
    let root = response.metadata.locale.is_some_and(|l| l.is_unknown());
    Some((response.payload.cast(), root))
}

/// The locale's own units first. The outlier markers hold no sanctioned unit but weeks, months
/// and years, and would cost another 470 KiB.
const LOADERS: [Load; 11] = [
    load::<UnitsNamesLengthCoreV1>,
    load::<UnitsNamesMassCoreV1>,
    load::<UnitsNamesVolumeCoreV1>,
    load::<UnitsNamesAreaCoreV1>,
    load::<UnitsNamesDurationCoreV1>,
    load::<UnitsNamesLengthExtendedV1>,
    load::<UnitsNamesMassExtendedV1>,
    load::<UnitsNamesVolumeExtendedV1>,
    load::<UnitsNamesAreaExtendedV1>,
    load::<UnitsNamesDurationExtendedV1>,
    load::<UnitsNamesDurationOutlierV1>,
];

/// The plural patterns of one unit at one width, such as `{0} kg` and `{0} kilograms`.
pub(crate) struct UnitNames {
    names: Names,
    plurals: PluralRules,
}

impl UnitNames {
    /// `width` is `short`, `narrow` or `long`.
    pub(crate) fn new(locale: &Locale, unit: &str, width: &str) -> Result<Self, Error> {
        let unsupported = || range(format!("Intl.NumberFormat unit \"{unit}\" is not supported"));
        let key = format!("{width}-{unit}");
        let attributes = DataMarkerAttributes::try_from_str(&key).map_err(|_| unsupported())?;
        let data_locale = DataLocale::from(locale);
        let mut metadata = DataRequestMetadata::default();
        // Most categories lack the unit, which is not worth a log line.
        metadata.silent = true;
        let id = DataIdentifierBorrowed::for_marker_attributes_and_locale(attributes, &data_locale);
        let req = DataRequest { id, metadata };
        // A category that lacks the locale falls back to the root names, which only stand in
        // when no category has the unit in the locale itself.
        let mut root = None;
        let mut found = None;
        for load in LOADERS {
            match load(req) {
                Some((names, false)) => {
                    found = Some(names);
                    break;
                }
                Some((names, true)) => {
                    root.get_or_insert(names);
                }
                None => {}
            }
        }
        let names = found.or(root).ok_or_else(unsupported)?;
        let plurals = PluralRules::try_new_cardinal(PluralRulesPreferences::from(locale)).map_err(data_error)?;
        Ok(Self { names, plurals })
    }

    /// `value` written into the pattern its plural category picks, or the `other` pattern for
    /// NaN and infinity.
    pub(crate) fn format(&self, value: &Decimal, decimal: &DecimalFormatter, special: bool) -> Sink {
        let names = self.names.get();
        let pattern =
            if special { names.elements.get_default().1 } else { names.get(PluralOperands::from(value), &self.plurals) };
        Sink::of(&pattern.interpolate((decimal.format(value),)))
    }
}

#[cfg(test)]
#[path = "unit_tests.rs"]
mod tests;
