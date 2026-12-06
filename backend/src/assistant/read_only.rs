use std::sync::LazyLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::{
    domain::{DayType, FilterPatch, FilterSet, StationFilter, StationId},
    error::ApiError,
};

use super::{
    actions::Interpretation,
    stub::{filter_patch, station_pattern, station_value},
};

pub const MAX_RANKED_TRIPS: usize = 8;

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum ReadOperation {
    Count,
    Longest {
        limit: usize,
    },
    CompareDayTypes,
    CompareDepartures {
        first: StationFilter,
        second: StationFilter,
    },
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReadRequest {
    pub operation: ReadOperation,
    pub patch: FilterPatch,
    pub all_trips: bool,
    pub within_view: bool,
}

impl ReadRequest {
    pub fn replaces_view_filter(&self, active: &FilterSet, effective: &FilterSet) -> bool {
        self.within_view
            && (active
                .date_from
                .is_some_and(|from| effective.date_from.is_none_or(|date| date < from))
                || active
                    .date_to
                    .is_some_and(|to| effective.date_to.is_none_or(|date| date > to))
                || active.station.is_some()
                    && (active.station != effective.station
                        || matches!(self.operation, ReadOperation::CompareDepartures { .. }))
                || active.destination_station.is_some()
                    && active.destination_station != effective.destination_station
                || active.day_of_week.is_some()
                    && (active.day_of_week != effective.day_of_week
                        || matches!(self.operation, ReadOperation::CompareDayTypes))
                || active.day_type.is_some()
                    && (active.day_type != effective.day_type
                        || matches!(self.operation, ReadOperation::CompareDayTypes))
                || active.bike_type.is_some() && active.bike_type != effective.bike_type)
    }

    pub fn filters(&self, active: &FilterSet) -> Result<FilterSet, ApiError> {
        let mut filters = if self.all_trips {
            self.patch.apply(&FilterSet::default())
        } else {
            self.patch.apply(active)
        };
        if self.patch.day_of_week.is_some() && self.patch.day_type.is_none() {
            filters.day_type = None;
        }
        if self.patch.day_type.is_some() && self.patch.day_of_week.is_none() {
            filters.day_of_week = None;
        }
        match self.operation {
            ReadOperation::Longest { limit } if !(1..=MAX_RANKED_TRIPS).contains(&limit) => {
                return Err(ApiError::invalid("Ask for one to eight ranked trips."));
            }
            ReadOperation::CompareDepartures { first, second }
                if first == second
                    || first.station_id().is_none()
                    || second.station_id().is_none() =>
            {
                return Err(ApiError::invalid(
                    "Choose two different departure stations.",
                ));
            }
            _ => {}
        }
        filters.normalize()?;
        Ok(filters)
    }
}

fn pattern(source: &str) -> Regex {
    Regex::new(source).expect("valid read-only question pattern")
}

static COURTESY: LazyLock<Regex> = LazyLock::new(|| {
    pattern(r"(?i)^(?:please\s+|(?:can|could)\s+you\s+(?:tell|show)\s+me\s+|(?:tell|show)\s+me\s+)")
});
static MONTH_NAME: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?i)\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\b",
    )
});
static TWO_DAY_GROUPS: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?i)\b(?:weekdays?\b.*\bweekends?|weekends?\b.*\bweekdays?)\b"));
const NUMBERS: [&str; MAX_RANKED_TRIPS] = [
    "one", "two", "three", "four", "five", "six", "seven", "eight",
];
static LEADING_DATES: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?i)^for (?:these|the same) dates,\s*"));
static COUNT: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?i)^(?:and\s+)?(?:how many|count(?: the)?)\s+(?:(?:trips?|rides?)(?:\s+|$)|of (?:these|those)(?:\s+|$))(?P<scope>.*)$",
    )
});
static LONGEST: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?ix)^(?:what\s+(?:are|were|is|was)(?:\s+the)?|how\s+long\s+was\s+the|which\s+was\s+the|list(?:\s+the)?|show(?:\s+me)?(?:\s+the)?)
      \s+(?:(?:top\s+)?(?P<limit>\d+|one|two|three|four|five|six|seven|eight)\s+)?
      longest\s+(?:(?P<bike>e-bike|classic)\s+)?(?:trips?|rides?)(?:\s+(?P<scope>.*))?$",
    )
});
static DAYS_COMPARE: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?ix)^(?:compare\s+(?:trip|ride)\s+counts?\s+(?:on\s+)?|were\s+there\s+more\s+(?:trips|rides)\s+on\s+)
      (?:weekdays\s+(?:and|or|vs\.?|versus)\s+weekends|weekends\s+(?:and|or|vs\.?|versus)\s+weekdays)(?:\s+(?P<scope>.*))?$",
    )
});
static STATIONS_COMPARE: LazyLock<Regex> = LazyLock::new(|| {
    let stations = station_pattern();
    pattern(&format!(
        r"(?ix)^did\s+more\s+(?:trips|rides)\s+(?:start|depart)\s+(?:at|from)
        \s+(?P<first>{stations})\s+or\s+(?P<second>{stations})
        (?:\s+(?P<scope>.*?))?(?:\?\s+by\s+how\s+many)?$"
    ))
});
static QUESTION: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?i)^(?:and\s+)?(?:how|what (?:was|is|are|were)|which|when|where|why|who|did|does|were there|was .+ busier|compare|count)\b",
    )
});
static AMBIGUOUS: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?i)\b(?:biggest|busiest|busier)\b"));
static ALL_TRIPS: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?i)\b(?:across|among|for|in) all (?:trips|rides)\b|\b(?:across|in) the (?:whole|entire) dataset\b",
    )
});
static IN_VIEW: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?i)\b(?:in|from|among)\s+(?:this\s+view|these\s+results|the\s+current\s+(?:view|results)|those\s+results)\b",
    )
});
static SCOPE: LazyLock<Regex> = LazyLock::new(|| {
    let stations = station_pattern();
    pattern(&format!(
        r"(?ix)^(?:
            \s+ | [,?]
            | \b(?:are\s+there|were\s+there|are|were|went|go|going|rode|happened|occurred|and)\b
            | \b(?:in|from|among)\s+(?:this\s+view|these\s+results|the\s+current\s+(?:view|results)|those\s+results)\b
            | \b(?:from|to|left)\s+(?:the\s+)?(?:{stations})(?:\s+station)?\b
            | \b(?:start(?:ed|ing)?|depart(?:ed|ing)?|arriv(?:ed|ing)?|end(?:ed|ing)?|finish(?:ed|ing)?)\s+(?:at|from|in)\s+(?:the\s+)?(?:{stations})(?:\s+station)?\b
            | \b(?:on\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekday|weekend)s?\b
            | \b(?:on|in|during)\s+(?:january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+\d{{1,2}}(?:\s*[-–—]\s*\d{{1,2}})?)?\b
            | \b(?:on|from)\s+\d{{4}}-\d{{2}}-\d{{2}}(?:\s+(?:through|to)\s+\d{{4}}-\d{{2}}-\d{{2}})?\b
            | \b(?:on\s+)?(?:classic|e-bike)(?:\s+bikes?)?\b
        )*$"
    ))
});

fn clarification(message: &str) -> Interpretation {
    Interpretation::Clarify {
        message: message.into(),
    }
}

pub(super) fn parse(message: &str) -> Option<Result<ReadRequest, Interpretation>> {
    let question = message.trim().trim_end_matches(['.', '?', '!']);
    let question = LEADING_DATES.replace(question, "");
    let question = COURTESY.replace(question.as_ref(), "");
    let question = question.as_ref();
    let scope = |parts: &regex::Captures<'_>| {
        parts
            .name("scope")
            .map(|value| value.as_str().to_owned())
            .unwrap_or_default()
    };
    let (operation, scope, bike) = if let Some(parts) = COUNT.captures(question) {
        (ReadOperation::Count, scope(&parts), None)
    } else if let Some(parts) = LONGEST.captures(question) {
        let limit = parts.name("limit").map_or(Some(1), |value| {
            value.as_str().parse().ok().or_else(|| {
                NUMBERS
                    .iter()
                    .position(|number| number.eq_ignore_ascii_case(value.as_str()))
                    .map(|index| index + 1)
            })
        });
        let Some(limit @ 1..=MAX_RANKED_TRIPS) = limit else {
            return Some(Err(clarification(
                "How many trips should I list? Choose one to eight.",
            )));
        };
        (
            ReadOperation::Longest { limit },
            scope(&parts),
            parts.name("bike").map(|bike| bike.as_str()),
        )
    } else if let Some(parts) = DAYS_COMPARE.captures(question) {
        (ReadOperation::CompareDayTypes, scope(&parts), None)
    } else if let Some(parts) = STATIONS_COMPARE.captures(question) {
        let first = station_value(&parts["first"]).filter(|station| station.station_id().is_some());
        let second =
            station_value(&parts["second"]).filter(|station| station.station_id().is_some());
        let (Some(first), Some(second)) = (first, second) else {
            return Some(Err(clarification(
                "Choose two departure stations to compare.",
            )));
        };
        if first == second {
            return Some(Err(clarification(
                "Choose two different departure stations to compare.",
            )));
        }
        (
            ReadOperation::CompareDepartures { first, second },
            scope(&parts),
            None,
        )
    } else if QUESTION.is_match(question) {
        return Some(Err(if AMBIGUOUS.is_match(question) {
            clarification(
                "What should I compare? For station activity, you can ask which station had more departures.",
            )
        } else {
            Interpretation::Unsupported {
                message: "I can answer trip counts, longest rides, and comparisons by departure station or weekday versus weekend.".into(),
            }
        }));
    } else {
        return None;
    };

    let all_trips = ALL_TRIPS.is_match(&scope);
    let within_view = IN_VIEW.is_match(&scope);
    if all_trips && within_view {
        return Some(Err(clarification(
            "Should I use this view or the full dataset?",
        )));
    }
    let scope = ALL_TRIPS.replace_all(&scope, " ");
    if !SCOPE.is_match(&scope)
        || MONTH_NAME.find_iter(&scope).count() > 1
        || TWO_DAY_GROUPS.is_match(&scope)
    {
        return Some(Err(clarification(
            "Which results should I use? You can name a route, date range, day, or bike type.",
        )));
    }
    let filter_text = format!("trips {} {}", scope.trim(), bike.unwrap_or_default());
    let lower = filter_text.to_ascii_lowercase();
    if lower.contains("classic") && lower.contains("e-bike") {
        return Some(Err(clarification(
            "Which bike type should I use? Choose classic or e-bike.",
        )));
    }
    let patch = match filter_patch(&filter_text) {
        Ok(patch) => patch,
        Err(feedback) => return Some(Err(feedback)),
    };
    if (patch.day_type.is_some() && patch.day_of_week.is_some())
        || (matches!(operation, ReadOperation::CompareDayTypes)
            && (patch.day_type.is_some() || patch.day_of_week.is_some()))
        || (matches!(operation, ReadOperation::CompareDepartures { .. }) && patch.station.is_some())
    {
        return Some(Err(clarification(
            "Which groups should I use for this question?",
        )));
    }
    Some(Ok(ReadRequest {
        operation,
        patch,
        all_trips,
        within_view,
    }))
}

pub fn station_label(station: StationFilter) -> &'static str {
    station
        .station_id()
        .map_or("Downtown stations", destination_label)
}

fn destination_label(station: StationId) -> &'static str {
    match station {
        StationId::Market => "Market",
        StationId::Union => "Union",
        StationId::Central => "Central",
        StationId::Lakeside => "Lakeside",
        StationId::Riverside => "Riverside",
        StationId::WestPark => "West Park",
    }
}

pub fn describe_scope(filters: &FilterSet, current: bool) -> String {
    let mut parts = Vec::new();
    match (filters.date_from, filters.date_to) {
        (Some(from), Some(to)) if from == to => parts.push(from.to_string()),
        (Some(from), Some(to)) => parts.push(format!("{from} through {to}")),
        (Some(from), None) => parts.push(format!("from {from}")),
        (None, Some(to)) => parts.push(format!("through {to}")),
        _ => {}
    }
    if let Some(station) = filters.station {
        parts.push(format!("departing {}", station_label(station)));
    }
    if let Some(station) = filters.destination_station {
        parts.push(format!("arriving at {}", destination_label(station)));
    }
    if let Some(day) = filters.day_type {
        parts.push(
            match day {
                DayType::Weekday => "weekdays",
                DayType::Weekend => "weekends",
            }
            .into(),
        );
    }
    if let Some(day) = filters.day_of_week {
        parts.push(format!("{}s", day.name()));
    }
    if let Some(bike) = filters.bike_type {
        parts.push(bike.label().into());
    }
    if let Some(minutes) = filters.min_duration_minutes {
        parts.push(format!("at least {minutes} min"));
    }
    if let Some(text) = &filters.text {
        parts.push(format!("text matching “{text}”"));
    }
    if parts.is_empty() {
        return "Across all trips in the dataset".into();
    }
    let label = if current {
        "Using the dashboard’s current filters"
    } else {
        "Using a separate query"
    };
    format!("{label} ({})", parts.join(", "))
}

static RANKED_REFERENCE: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?i)^(?:please\s+)?open\s+(?:that trip|the (first|second|third|fourth|fifth|sixth|seventh|eighth)(?: one| trip| ride)?)(?:,?\s+please)?[.!?]?$",
    )
});

pub(super) fn ranked_reference(message: &str) -> Option<Option<usize>> {
    let parts = RANKED_REFERENCE.captures(message.trim())?;
    let Some(ordinal) = parts.get(1) else {
        return Some(None);
    };
    [
        "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth",
    ]
    .iter()
    .position(|word| word.eq_ignore_ascii_case(ordinal.as_str()))
    .map(Some)
}
