use std::sync::LazyLock;

use chrono::{Days, NaiveDate};
use regex::Regex;

use crate::domain::{
    BikeType, DayOfWeek, DayType, FilterPatch, Sort, StationFilter, StationId, TrendMode,
};

use super::{
    AssistantProvider, AssistantSource, DashboardContext, InterpretRequest, ProviderFuture,
    ProviderOutput,
    actions::{Action, Interpretation, TripLookup, TripSelection, apply_to_query},
    read_only,
};

fn pattern(source: &str) -> Regex {
    Regex::new(source).expect("valid assistant pattern")
}

static CLAUSES: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?i)(?:\s*,?\s+then\s+|;\s*|\s+and\s+((?:please\s+)?(?:sort|go to|next page|previous page|back one page|switch|change|open|inspect|clear|remove|how many|what are|what was|count)\b))",
    )
});
static TRIP: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?i)\b(?:open|inspect|show(?: me)?|look up|details for)\s+(?:the\s+)?(?:trip\s*)?#\s*(\d+)\b|\b(?:open|inspect|show(?: me)?|look up|details for)\s+(?:the\s+)?trip\s+(\d+)\b",
    )
});
static OPEN_TRIP_LOOKUP: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?ix)^(?:(?:can|could|would)\s+you\s+|please\s+)?
        (?:open|inspect|pull\s+up|(?:can|could|may)\s+I\s+see
           |show\s+(?:me\s+)?(?:the\s+)?details\s+(?:for|of)
           |i['’]m\s+looking\s+for)\s+(?P<description>.*\b(?:trip|ride)\b.*)$",
    )
});
static LONGEST_TRIP: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?i)\b(?:longest|took\s+(?:the\s+)?most\s+time)\b"));
static EXACT_TRIP_DURATION: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?ix)\b(?: (?P<hours>\d+)[\s-]*(?:hours?|hrs?|h)\b
             (?:\s*(?:and\s+)?(?P<remainder>\d+)[\s-]*(?:minutes?|mins?|m)\b)?
           | (?P<minutes>\d+)[\s-]*(?:minutes?|mins?|m)\b )",
    )
});
static NONEXACT_DURATION: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?ix)\b(?:about|around|roughly|approximately|between|under|over|less\s+than
        |more\s+than|at\s+(?:most|least)|up\s+to|or|not|except|without)\b
        |\b\d+(?:[.,]\d+|\s*[-–—]\s*\d+)\b",
    )
});
static MAX_DURATION: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?ix)\b(?:under|less\s+than|at\s+most|up\s+to)\s+\d+\s*(?:minutes?|mins?|hours?|hrs?)\b",
    )
});
static LOOKUP_ROUTE: LazyLock<Regex> = LazyLock::new(|| {
    let stations = station_pattern();
    pattern(&format!(
        r"(?i)\b(?:from\s+(?:the\s+)?)?({stations})\s+to\s+({stations})\b"
    ))
});
static UNBOUND_LOOKUP: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?ix)\b(?:from|depart(?:s|ed|ing)?|left|start(?:s|ed|ing)?\s+(?:at|from)
        |last|next|yesterday|today|shortest|fastest|distance|e-bike|electric\s+bike|classic|minutes?|mins?|hours?|hrs?|seconds?|secs?)\b",
    )
});
static PAGE: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"\bpage\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b"));
const ORDINALS: [&str; 10] = [
    "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
];
static ORDINAL_PAGE: LazyLock<Regex> =
    LazyLock::new(|| pattern(&format!(r"\b({})\s+page\b", ORDINALS.join("|"))));
static DURATION_RANGE: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"\b(?:sort|order|rank)\s+(?:the\s+)?(?:rides|trips)\s+from\s+(longest|shortest)\s+to\s+(longest|shortest)\b",
    )
});
static REOPEN_TRIP: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?ix)^(?:(?:can|could|would)\s+you\s+|please\s+)?
        (?:reopen\s+(?:(?:the|that|last)\s+)?trip(?:\s+we\s+just\s+looked\s+at)?
           |open\s+(?:that\s+one|that\s+trip|it)\s+again
           |open\s+(?:the\s+)?last\s+trip)
        (?:,?\s+please)?[.!?]?$",
    )
});
static PREVIOUS_PAGE: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?i)\b(?:(?:previous|prev)\s+page|back\s+(?:a|one|1)\s+page)\b"));
static NEXT_PAGE: LazyLock<Regex> = LazyLock::new(|| pattern(r"(?i)\bnext\s+page\b"));
static DURATION_ORDER: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"\b(longest|shortest)\s+(?:(?:bike\s+)?(?:rides?|trips?)\s+)?(?:first|at\s+the\s+top)\b",
    )
});
static ISO: LazyLock<Regex> = LazyLock::new(|| pattern(r"\b\d{4}-\d{2}-\d{2}\b"));
static MONTH: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"\b(january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+(\d{1,2})(?:\s*(?:–|—|-|to|through)\s*(\d{1,2}))?)?\b",
    )
});
static MIN_DURATION: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"\b(?:at least|minimum(?: duration)?(?: of)?|duration of at least)\s+(\d+)(?:\s*min(?:ute)?s?\b|\b)",
    )
});
const TEXT_COMMAND: &str = r"\b(?:text(?: match)?|search(?: for)?|containing|match(?:ing)?)";
static DEPARTURE_FROM: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?i)\b(?:trips?|rides?)\s+from\s+(?:the\s+)?(?P<term>[a-z]+)\b"));
static INVALID_DURATION_VALUE: LazyLock<Regex> = LazyLock::new(|| {
    pattern(r"(?i)\b(?:minimum(?: duration)?(?: of)?|at least)\s+\d+[a-z]+\s+minutes?\b")
});
static DAY_VALUE: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?i)\b(?:on|only)\s+(?P<term>[a-z]{4,})\b"));
static MONTH_VALUE: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?i)\b(?:in|during)\s+(?P<term>[a-z]{4,})\b"));
static BIKE_VALUE: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?i)\b(?P<term>[a-z-]{5,})\s+bikes?\b"));
static ELECTRIC_BIKE: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?i)\b(?:e[-\s]?bikes?|electric\s+(?:bikes?|bicycles?))\b"));
static TEXT: LazyLock<Regex> = LazyLock::new(|| {
    pattern(&format!(
        r#"(?i){TEXT_COMMAND}\s+["“]?(.+?)["”]?(?:\s*,?\s+please)?$"#
    ))
});
static QUOTED_SEARCH: LazyLock<Regex> = LazyLock::new(|| {
    pattern(&format!(
        r#"(?i){TEXT_COMMAND}\s+(?P<literal>"[^"]*"|“[^”]*”|'[^']*'|‘[^’]*’)"#
    ))
});
static SEARCH_CONTINUATION: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?i)\band\s+(?:show|filter|include|only|that|which)\b"));
const STATION_FILTERS: [(&str, StationFilter); 7] = [
    ("downtown", StationFilter::Downtown),
    ("central", StationFilter::Central),
    ("market", StationFilter::Market),
    ("union", StationFilter::Union),
    ("riverside", StationFilter::Riverside),
    ("west park", StationFilter::WestPark),
    ("lakeside", StationFilter::Lakeside),
];
pub(super) fn station_pattern() -> String {
    STATION_FILTERS
        .map(|(name, _)| name.replace(' ', r"\s+"))
        .join("|")
}

static ARRIVAL_FILTER: LazyLock<Regex> = LazyLock::new(|| {
    let stations = station_pattern();
    pattern(&format!(
        r"(?ix)\b(?:arriv(?:e[ds]?|ing|als?)|destinations?|(?:end|drop[\s-]?off)\s+stations?)\b
        |\b(?:end(?:s|ed|ing)?|finish(?:es|ed|ing)?|drop(?:s|ped|ping)?\s+off)\s+at\b
        |\bfrom\s+(?:the\s+)?(?:{stations})(?:\s+station)?\s+to\b
        |\bfrom\s+(?:[a-z][a-z'-]*\s+){{1,4}}to\s+(?:the\s+)?(?:{stations})\b
        |\b(?:rides?|trips?)\s+to\b
        |\b(?:heading|headed|going)\s+to\s+(?:the\s+)?(?:{stations})\b"
    ))
});
static ARRIVAL_STATION: LazyLock<Regex> = LazyLock::new(|| {
    let stations = station_pattern();
    pattern(&format!(
        r"(?ix)\b(?:arriv(?:e[ds]?|ing|als?)\s+(?:at|in|to)
            |(?:end(?:s|ed|ing)?|finish(?:es|ed|ing)?|drop(?:s|ped|ping)?\s+off)\s+at
            |(?:arrival\s+station|destination(?:\s+station)?)(?:\s+is)?
            |(?:from\s+(?:the\s+)?(?:{stations})(?:\s+station)?|rides?|trips?|heading|headed|going)\s+to)
          \s+(?:the\s+)?(?P<station>{stations})\b"
    ))
});
const DEPARTURE_ROLE: &str =
    r"\b(?:left|start(?:s|ed|ing)?\s+(?:at|from)|depart(?:s|ed|ing|ure)?\s+(?:at|from))";
static DEPARTURE_INTENT: LazyLock<Regex> =
    LazyLock::new(|| pattern(&format!(r"(?i){DEPARTURE_ROLE}\b")));
static DEPARTURE_STATION: LazyLock<Regex> = LazyLock::new(|| {
    let stations = station_pattern();
    pattern(&format!(
        r"(?ix)(?:{DEPARTURE_ROLE}|\bfrom)\s+(?:the\s+)?(?P<station>{stations})\b"
    ))
});
static STATION_MENTION: LazyLock<Regex> =
    LazyLock::new(|| pattern(&format!(r"(?i)\b(?:{})\b", station_pattern())));
static CLEAR_ARRIVAL: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?i)^(?:clear|remove)\s+(?:the\s+)?(?:arrival station|destination(?: station)?)\s+filter[.!?]?$",
    )
});
static READ_ONLY_COUNT: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?i)^\s*(?:and\s+)?(?:how many|count|what(?:'s| is) the count)\b"));
static DIRECTION_EXCLUSION: LazyLock<Regex> = LazyLock::new(|| {
    pattern(r"(?i)\b(?:(?:don|didn|doesn|wasn|weren)['’]t|not|never|except|excluding|without)\b")
});
static PRESERVE_VIEW: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?ix)\b(?:do\s+not|don['’]t|never)\s+(?:clear|reset|sort|order|rank|filter|change|update|switch|apply|remove|drop|open)\b
        |\b(?:leave|keep)\s+(?:the\s+)?(?:dashboard|view|filters|sort|chart|everything)
          \s+(?:exactly\s+)?(?:unchanged|as\s+(?:it\s+)?is)\b",
    )
});
static REMOVE_DAY_FILTER: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?ix)^(?:please\s+)?
        (?:drop|keep\s+everything(?:\s+else)?\s+except(?:\s+for)?
           |keep\s+the\s+station\s+and\s+dates\s*,?\s+but\s+drop)
        \s+(?:the\s+)?(weekday|weekend)s?(?:\s+filter)?\s*[.!?]?$",
    )
});
static UNCLEAR_DAY_FILTER: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?ix)\b(?:wek(?:day|end)|week(?:dya|edn|nd))s?\b
        |\b(?:except(?:\s+for)?|excluding|without|drop|not|no)\s+(?:the\s+)?(?:weekday|weekend)s?\b",
    )
});

static NAMED_DAY: LazyLock<Regex> = LazyLock::new(|| {
    let names = DayOfWeek::ALL.map(DayOfWeek::name).join("|");
    pattern(&format!(r"(?i)\b(?:{names})s?\b"))
});
static AMBIGUOUS_NAMED_DAY: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?i)\b(?:last|next|this|every other|don['’]t|not|no|never|except|exclude|excluding|skip|without|before|after|rather than|instead of)\b",
    )
});
static ADD_NAMED_DAY: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?i)\b(?:also|too|as well|include|add)\b"));
static CLEAR_NAMED_DAY: LazyLock<Regex> = LazyLock::new(|| {
    pattern(r"(?i)^(?:clear|remove)\s+(?:the\s+)?day[- ]of[- ]week(?:\s+filter)?$")
});

pub struct Stub;

impl AssistantProvider for Stub {
    fn interpret<'a>(&'a self, input: &'a InterpretRequest) -> ProviderFuture<'a> {
        Box::pin(async move {
            Ok(ProviderOutput {
                source: AssistantSource::RustParser,
                interpretation: interpret_stub(input),
                usage: None,
            })
        })
    }
}

fn interpret_stub(input: &InterpretRequest) -> Interpretation {
    let Some(dashboard) = &input.dashboard else {
        return unsupported(
            "Open Dashboards and choose Bike-share trips to ask about the dashboard.",
        );
    };
    if let Some(question) = read_only::parse(&input.message) {
        return match question {
            Ok(request) => Interpretation::Actions {
                actions: vec![Action::ReadDashboard { request }],
            },
            Err(feedback) => feedback,
        };
    }
    let mut tentative = dashboard.query.clone();
    let mut actions = Vec::new();
    for clause in clauses(input.message.trim()) {
        if let Err(feedback) = append_action(clause, &mut tentative, &mut actions) {
            return feedback;
        }
    }
    if actions.len() > 6 {
        return clarify("Send up to six dashboard changes at a time.");
    }
    Interpretation::Actions { actions }
}

pub(super) fn clauses(message: &str) -> Vec<&str> {
    let mut literals = QUOTED_SEARCH.find_iter(message).peekable();
    let mut parts = Vec::new();
    let mut start = 0;
    for captures in CLAUSES.captures_iter(message) {
        let separator = captures.get(0).expect("separator");
        while literals
            .peek()
            .is_some_and(|literal| literal.end() <= separator.start())
        {
            literals.next();
        }
        if literals
            .peek()
            .is_some_and(|literal| literal.start() <= separator.start())
        {
            continue;
        }
        parts.push(message[start..separator.start()].trim());
        start = captures
            .get(1)
            .map_or(separator.end(), |command| command.start());
    }
    parts.push(message[start..].trim());
    parts
}

pub(super) fn relative_page_offset(clause: &str) -> Option<isize> {
    let clause = QUOTED_SEARCH.replace_all(clause, " ");
    if NEXT_PAGE.is_match(&clause) {
        Some(1)
    } else if PREVIOUS_PAGE.is_match(&clause) {
        Some(-1)
    } else {
        None
    }
}

fn any_filter_criterion(message: &str, matches: impl Fn(&str) -> bool) -> bool {
    clauses(message).into_iter().any(|clause| {
        let Some(search) = TEXT.find(clause) else {
            return matches(clause);
        };
        matches(&clause[..search.start()])
            || SEARCH_CONTINUATION
                .find(search.as_str())
                .is_some_and(|next| matches(&search.as_str()[next.start()..]))
    })
}

fn near_filter_value(value: &str, candidates: &[&str]) -> bool {
    let value = value.as_bytes();
    if candidates
        .iter()
        .any(|candidate| candidate.as_bytes() == value)
    {
        return false;
    }

    candidates.iter().any(|candidate| {
        let candidate = candidate.as_bytes();
        let unchanged = value
            .iter()
            .zip(candidate)
            .take_while(|(left, right)| left == right)
            .count();
        let (left, right) = (&value[unchanged..], &candidate[unchanged..]);
        match left.len().cmp(&right.len()) {
            std::cmp::Ordering::Equal => {
                left.get(1..) == right.get(1..)
                    || left.len() >= 2
                        && left[0] == right[1]
                        && left[1] == right[0]
                        && left[2..] == right[2..]
            }
            std::cmp::Ordering::Less => Some(left) == right.get(1..),
            std::cmp::Ordering::Greater => left.get(1..) == Some(right),
        }
    })
}

fn unclear_filter_value(criteria: &str) -> Option<Interpretation> {
    let lower = criteria.to_ascii_lowercase();
    let unknown_departure = any_filter_criterion(&lower, |text| {
        if DEPARTURE_STATION.is_match(text) {
            return false;
        }
        let station_names = STATION_FILTERS.map(|(name, _)| name);
        DEPARTURE_INTENT.is_match(text)
            || DEPARTURE_FROM
                .captures(text)
                .is_some_and(|found| near_filter_value(&found["term"], &station_names))
    });
    if unknown_departure {
        return Some(clarify(
            "Which departure station should I use? Check the station name.",
        ));
    }
    let days = DayOfWeek::ALL.map(DayOfWeek::name);
    let months = [
        "january",
        "february",
        "march",
        "april",
        "june",
        "july",
        "august",
        "september",
        "october",
        "november",
        "december",
    ];
    for (context, values, accepts_plural, feedback) in [
        (
            &*DAY_VALUE,
            days.as_slice(),
            true,
            "Which day of the week should I use? Check the day name.",
        ),
        (
            &*MONTH_VALUE,
            months.as_slice(),
            false,
            "Which month should I use? Check the month name.",
        ),
        (
            &*BIKE_VALUE,
            ["classic", "electric", "e-bike"].as_slice(),
            false,
            "Which bike type should I use? Choose classic or e-bike.",
        ),
    ] {
        if any_filter_criterion(&lower, |text| {
            context.captures_iter(text).any(|hit| {
                let value = &hit["term"];
                let value = if accepts_plural {
                    value.trim_end_matches('s')
                } else {
                    value
                };
                near_filter_value(value, values)
            })
        }) {
            return Some(clarify(feedback));
        }
    }
    if any_filter_criterion(&lower, |text| INVALID_DURATION_VALUE.is_match(text)) {
        return Some(clarify(
            "Enter the minimum duration as a number of minutes.",
        ));
    }
    None
}

pub(super) fn resolve_locally(
    message: &str,
    dashboard: &DashboardContext,
) -> Option<Interpretation> {
    if let Some(question) = read_only::parse(message) {
        return question.err();
    }
    if let Some(reference) = read_only::ranked_reference(message) {
        let trip_id = match reference {
            Some(index) => dashboard.ranked_trip_ids.get(index).copied(),
            None => match dashboard.ranked_trip_ids.as_slice() {
                [trip_id] => Some(*trip_id),
                _ => None,
            },
        };
        return Some(match trip_id {
            Some(trip_id) => Interpretation::Actions {
                actions: vec![Action::OpenTrip { trip_id }],
            },
            None => clarify(
                "Which trip should I open? Give its position in the last ranking or enter a trip number.",
            ),
        });
    }
    let parts = clauses(message);
    if parts.len() > 1 && parts.iter().any(|part| read_only::parse(part).is_some()) {
        return Some(clarify(
            "Ask the question separately from dashboard changes.",
        ));
    }
    let criteria = QUOTED_SEARCH.replace_all(message, " ");
    if any_filter_criterion(&criteria, |text| PRESERVE_VIEW.is_match(text)) {
        return Some(unsupported("I’ll leave the dashboard as it is."));
    }
    if let Some(feedback) = unclear_filter_value(&criteria) {
        return Some(feedback);
    }
    if let Some(removal) = REMOVE_DAY_FILTER.captures(message.trim()) {
        let day_type = if removal[1].eq_ignore_ascii_case("weekend") {
            DayType::Weekend
        } else {
            DayType::Weekday
        };
        return Some(if dashboard.query.filters.day_type == Some(day_type) {
            Interpretation::Actions {
                actions: vec![Action::SetFilters {
                    patch: FilterPatch {
                        day_type: Some(None),
                        ..Default::default()
                    },
                }],
            }
        } else {
            clarify("That day filter isn’t active. Which days should I show?")
        });
    }
    if any_filter_criterion(&criteria, |text| UNCLEAR_DAY_FILTER.is_match(text)) {
        return Some(clarify(
            "Which day filter did you mean? Choose weekdays, weekends, or all days.",
        ));
    }
    for clause in clauses(message) {
        let instructions = QUOTED_SEARCH.replace_all(clause, " ");
        if OPEN_TRIP_LOOKUP.is_match(&instructions) {
            if let Err(feedback) = parse_clause(clause, dashboard.query.page) {
                return Some(feedback);
            }
        } else if any_filter_criterion(&instructions, |text| MAX_DURATION.is_match(text)) {
            return Some(clarify(
                "The dashboard supports a minimum duration. To open a specific trip, provide its exact duration or trip number.",
            ));
        }
        if any_filter_criterion(&instructions, |text| NAMED_DAY.is_match(text)) {
            if READ_ONLY_COUNT.is_match(clause) {
                return Some(unsupported(
                    "I can show trips for a day of the week in the dashboard. Ask me to show those trips.",
                ));
            }
            let patch = match filter_patch(clause) {
                Ok(patch) => patch,
                Err(feedback) => return Some(feedback),
            };
            let active = &dashboard.query.filters;
            if let Some(Some(requested)) = patch.day_of_week
                && (active.day_type.is_some() || active.day_of_week.is_some())
                && active.day_of_week != Some(requested)
                && any_filter_criterion(&instructions, |text| ADD_NAMED_DAY.is_match(text))
            {
                return Some(clarify(
                    "I can filter to one named day, weekdays, or weekends. To switch, remove the current day filter and choose the day you want.",
                ));
            }
        }
        if !any_filter_criterion(&instructions, |text| ARRIVAL_FILTER.is_match(text)) {
            continue;
        }
        if READ_ONLY_COUNT.is_match(clause) {
            return Some(unsupported(
                "I can show trips by arrival station in the dashboard. Ask me to show those trips.",
            ));
        }
        if any_filter_criterion(&instructions, |text| DIRECTION_EXCLUSION.is_match(text)) {
            return Some(clarify(
                "Which arrival station should I show? Choose a station to include.",
            ));
        }
        match parse_clause(clause, dashboard.query.page) {
            Ok(Action::SetFilters { patch }) if patch.destination_station.is_some() => {}
            Ok(Action::LookupTrip { lookup }) if lookup.destination_station.is_some() => {}
            Err(feedback) => return Some(feedback),
            _ => {
                return Some(clarify(
                    "Which arrival station should I filter by? Send other dashboard changes separately.",
                ));
            }
        }
    }
    if REOPEN_TRIP.is_match(message.trim()) {
        return Some(
            match dashboard.last_opened_trip_id.or(dashboard.selected_trip_id) {
                Some(trip_id) => Interpretation::Actions {
                    actions: vec![Action::OpenTrip { trip_id }],
                },
                None => clarify("Which trip should I reopen? Enter a trip number."),
            },
        );
    }
    None
}

fn append_action(
    clause: &str,
    query: &mut crate::domain::DashboardQuery,
    actions: &mut Vec<Action>,
) -> Result<(), Interpretation> {
    let action = parse_clause(clause, query.page)?;
    apply_to_query(query, &action)
        .map_err(|_| clarify("Check your date range, trip number, or page and try again."))?;
    actions.push(action);
    Ok(())
}

fn clarify(message: &str) -> Interpretation {
    Interpretation::Clarify {
        message: message.into(),
    }
}

fn unsupported(message: &str) -> Interpretation {
    Interpretation::Unsupported {
        message: message.into(),
    }
}

pub(super) fn parse_clause(clause: &str, page: usize) -> Result<Action, Interpretation> {
    let instructions = QUOTED_SEARCH.replace_all(clause, " ");
    let lower = instructions
        .trim_matches(|ch: char| ch.is_ascii_punctuation() || ch.is_whitespace())
        .to_lowercase();
    if lower.contains("busiest") || lower.contains("highest performing") {
        return Err(clarify(
            "What should I rank, and by which metric? You can sort trips by ride duration.",
        ));
    }
    if lower == "clear filters"
        || lower.contains("clear all filters")
        || lower.contains("reset filters")
        || lower == "show all trips"
    {
        return Ok(Action::ClearFilters);
    }
    if let Some(found) = TRIP.captures(&instructions) {
        let id = found
            .get(1)
            .or_else(|| found.get(2))
            .expect("matching capture")
            .as_str()
            .parse()
            .ok();
        return id
            .filter(|id| *id > 0)
            .map(|trip_id| Action::OpenTrip { trip_id })
            .ok_or_else(|| clarify("Which trip number should I open?"));
    }
    if let Some(found) = OPEN_TRIP_LOOKUP.captures(&lower) {
        return trip_lookup(&found["description"]);
    }
    if lower.contains("trip") && (lower.starts_with("open") || lower.contains("details")) {
        return Err(clarify("Which trip number should I open?"));
    }
    if let Some(offset) = relative_page_offset(clause) {
        return page
            .checked_add_signed(offset)
            .filter(|p| *p > 0)
            .map(|page| Action::SetPage { page })
            .ok_or_else(|| clarify("Which page number should I open?"));
    }
    if let Some(found) = PAGE.captures(&lower) {
        let value = &found[1];
        let page = value.parse::<usize>().ok().or_else(|| {
            [
                "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
            ]
            .iter()
            .position(|item| *item == value)
            .map(|index| index + 1)
        });
        return page
            .filter(|p| *p > 0)
            .map(|page| Action::SetPage { page })
            .ok_or_else(|| clarify("Enter a page number of one or greater."));
    }
    if let Some(found) = ORDINAL_PAGE.captures(&lower) {
        let page = ORDINALS
            .iter()
            .position(|ordinal| *ordinal == &found[1])
            .expect("known page ordinal")
            + 1;
        return Ok(Action::SetPage { page });
    }
    if let Some(direction) = DURATION_RANGE.captures(&lower) {
        if direction[1] == direction[2] {
            return Err(clarify("Should I sort by shortest or longest ride first?"));
        }
        return Ok(Action::SetSort {
            sort: if &direction[1] == "longest" {
                Sort::DurationDesc
            } else {
                Sort::DurationAsc
            },
        });
    }
    if let Some(direction) = DURATION_ORDER.captures(&lower) {
        return Ok(Action::SetSort {
            sort: if &direction[1] == "longest" {
                Sort::DurationDesc
            } else {
                Sort::DurationAsc
            },
        });
    }
    if lower.contains("sort")
        && (lower.contains("duration")
            || lower.contains("longest")
            || lower.contains("shortest")
            || lower.contains("fixture"))
    {
        let sort = if ["ascending", "shortest", "low to high"]
            .iter()
            .any(|part| lower.contains(part))
        {
            Sort::DurationAsc
        } else if ["descending", "longest", "high to low"]
            .iter()
            .any(|part| lower.contains(part))
        {
            Sort::DurationDesc
        } else if lower.contains("fixture") {
            Sort::Fixture
        } else {
            return Err(clarify("Should I sort by shortest or longest ride first?"));
        };
        return Ok(Action::SetSort { sort });
    }
    if ["switch", "show", "use", "change", "trend"]
        .iter()
        .any(|part| lower.contains(part))
    {
        if lower.contains("bars") || lower.contains("bar chart") {
            return Ok(Action::SetTrendMode {
                mode: TrendMode::Bar,
            });
        }
        if lower.contains("line chart") || lower.ends_with("to line") {
            return Ok(Action::SetTrendMode {
                mode: TrendMode::Line,
            });
        }
    }

    let patch = filter_patch(clause)?;
    if patch != FilterPatch::default() {
        return Ok(Action::SetFilters { patch });
    }
    Err(unsupported(
        "I can filter bike-share trips, sort by duration, change pages or the trend chart, and open trip details.",
    ))
}

fn trip_lookup(description: &str) -> Result<Action, Interpretation> {
    let ambiguous = || {
        clarify(
            "Enter the departure or arrival station, an exact duration in minutes, or the trip number.",
        )
    };
    if NONEXACT_DURATION.is_match(description) {
        return Err(ambiguous());
    }

    // Give station-pair shorthand the same roles as "from X to Y".
    let description = LOOKUP_ROUTE.replace(description, "from $1 to $2");
    let (station, destination_station) = if ARRIVAL_FILTER.is_match(&description) {
        let (station, destination) = directional_stations(&description)?;
        (station, Some(destination))
    } else {
        let station = DEPARTURE_STATION.captures(&description);
        if STATION_MENTION.find_iter(&description).count() > usize::from(station.is_some()) {
            return Err(ambiguous());
        }
        (
            station.and_then(|found| station_value(&found["station"])),
            None,
        )
    };

    let mut durations = EXACT_TRIP_DURATION.captures_iter(&description);
    let duration = durations.next();
    if durations.next().is_some() {
        return Err(ambiguous());
    }
    let duration_minutes = duration
        .as_ref()
        .map(|found| {
            let number = |value: Option<regex::Match<'_>>| {
                value
                    .map_or(Ok(0), |part| part.as_str().parse::<u32>())
                    .map_err(|_| ambiguous())
            };
            let hours = number(found.name("hours"))?;
            let minutes = number(found.name("minutes").or_else(|| found.name("remainder")))?;
            hours
                .checked_mul(60)
                .and_then(|hours| hours.checked_add(minutes))
                .ok_or_else(ambiguous)
        })
        .transpose()?;

    // Refuse unhandled date, bike, or duration qualifiers before opening a record.
    let mut remainder = description.to_string();
    if let Some(found) = duration.and_then(|hit| hit.get(0)) {
        remainder.replace_range(found.range(), " ");
    }
    let remainder = DEPARTURE_STATION.replace_all(&remainder, " ");
    let remainder = ARRIVAL_STATION.replace_all(&remainder, " ");
    if UNBOUND_LOOKUP.is_match(&remainder)
        || ISO.is_match(&remainder)
        || MONTH.is_match(&remainder)
        || NAMED_DAY.is_match(&remainder)
    {
        return Err(ambiguous());
    }
    let selection = if LONGEST_TRIP.is_match(&description) {
        TripSelection::Longest
    } else {
        TripSelection::Unique
    };
    if selection == TripSelection::Unique
        && duration_minutes.is_none()
        && ((station.is_none() && destination_station.is_none())
            || description.split_whitespace().any(|word| word == "took"))
    {
        return Err(ambiguous());
    }
    Ok(Action::LookupTrip {
        lookup: TripLookup {
            selection,
            station,
            destination_station,
            duration_minutes,
        },
    })
}

pub(super) fn station_value(name: &str) -> Option<StationFilter> {
    let normalized = name.split_whitespace().collect::<Vec<_>>().join(" ");
    STATION_FILTERS
        .iter()
        .find(|(key, _)| key.eq_ignore_ascii_case(&normalized))
        .map(|(_, value)| *value)
}

pub(super) fn filter_patch(original: &str) -> Result<FilterPatch, Interpretation> {
    let mut patch = FilterPatch::default();
    let original = original.trim_matches(|ch: char| {
        ch.is_whitespace() || (ch.is_ascii_punctuation() && ch != '"' && ch != '\'')
    });
    let lower = original.to_lowercase();
    let clear = lower.starts_with("remove ") || lower.starts_with("clear ");
    // Search terms can contain a station, date or bike label without adding an exact filter.
    let quoted = QUOTED_SEARCH.captures(original);
    let outside_quote;
    let criteria = if let Some(found) = quoted {
        let literal = found
            .name("literal")
            .expect("quoted search literal")
            .as_str();
        let first_char = literal.chars().next().expect("opening quote").len_utf8();
        let last_char = literal.char_indices().next_back().expect("closing quote").0;
        patch.text = Some((!clear).then(|| literal[first_char..last_char].into()));
        outside_quote = QUOTED_SEARCH.replace(original, " ").to_lowercase();
        outside_quote.as_str()
    } else if let Some(found) = TEXT.captures(original) {
        let text = found[1]
            .trim()
            .trim_matches(['"', '“', '”', '\''])
            .to_owned();
        patch.text = Some((!clear).then_some(text));
        lower
            .get(
                ..original[..found.get(0).expect("full match").start()]
                    .to_lowercase()
                    .len(),
            )
            .unwrap_or(&lower)
    } else {
        &lower
    };
    if clear && (criteria.contains("text") || criteria.contains("search")) {
        patch.text = Some(None);
    }
    if criteria.contains("weekend") {
        patch.day_type = Some((!clear).then_some(DayType::Weekend));
    } else if criteria.contains("weekday") {
        patch.day_type = Some((!clear).then_some(DayType::Weekday));
    }
    if CLEAR_NAMED_DAY.is_match(criteria) {
        patch.day_of_week = Some(None);
    } else {
        let mut days = NAMED_DAY
            .find_iter(criteria)
            .map(|hit| hit.as_str().trim_end_matches('s'));
        if let Some(name) = days.next() {
            if days.any(|other| other != name) || AMBIGUOUS_NAMED_DAY.is_match(criteria) {
                return Err(clarify(
                    "Which single day of the week should I show? For a specific date, enter the date.",
                ));
            }
            patch.day_of_week = Some(if clear {
                None
            } else {
                DayOfWeek::ALL.into_iter().find(|day| day.name() == name)
            });
        }
    }
    if ARRIVAL_FILTER.is_match(criteria) {
        if CLEAR_ARRIVAL.is_match(original) {
            patch.destination_station = Some(None);
            return Ok(patch);
        }
        if clear {
            return Err(clarify(
                "Which filter should I remove? You can say “clear the arrival station filter.”",
            ));
        }
        let (origin, destination) = directional_stations(criteria)?;
        patch.station = origin.map(Some);
        patch.destination_station = Some(Some(destination));
    } else {
        for (name, station) in STATION_FILTERS {
            if criteria
                .split(|ch: char| !ch.is_alphanumeric())
                .any(|word| word == name)
                || name.contains(' ') && criteria.contains(name)
            {
                if patch.station.is_some() && !clear {
                    return Err(clarify(
                        "Choose one departure station or the downtown group.",
                    ));
                }
                patch.station = Some((!clear).then_some(station));
            }
        }
        if clear && criteria.contains("station") {
            patch.station = Some(None);
        }
    }
    let electric = ELECTRIC_BIKE.is_match(criteria);
    let classic = criteria.contains("classic");
    if (electric && classic) || ((electric || classic) && DIRECTION_EXCLUSION.is_match(criteria)) {
        return Err(clarify(
            "Which bike type should I show? Choose classic or e-bike.",
        ));
    }
    if electric {
        patch.bike_type = Some((!clear).then_some(BikeType::EBike));
    } else if classic {
        patch.bike_type = Some((!clear).then_some(BikeType::Classic));
    } else if clear && criteria.contains("bike") {
        patch.bike_type = Some(None);
    }
    if let Some(found) = MIN_DURATION.captures(criteria) {
        let duration = found[1]
            .parse()
            .map_err(|_| clarify("Which minimum duration in minutes?"))?;
        patch.min_duration_minutes = Some((!clear).then_some(duration));
    } else if clear && criteria.contains("duration") {
        patch.min_duration_minutes = Some(None);
    }
    if clear && (criteria.contains("date") || MONTH.is_match(criteria)) {
        patch.date_from = Some(None);
        patch.date_to = Some(None);
    } else if let Some((from, to)) = date_range(criteria)? {
        patch.date_from = from.map(Some);
        patch.date_to = to.map(Some);
    }
    Ok(patch)
}

fn directional_stations(
    criteria: &str,
) -> Result<(Option<StationFilter>, StationId), Interpretation> {
    let ambiguous = || clarify("Choose one arrival station and, if needed, one departure station.");
    if criteria.split_whitespace().any(|word| word == "or") {
        return Err(ambiguous());
    }
    let mut bound = Vec::new();
    let mut origin = None;
    let mut destination = None;
    for (pattern, station) in [
        (&*DEPARTURE_STATION, &mut origin),
        (&*ARRIVAL_STATION, &mut destination),
    ] {
        for captures in pattern.captures_iter(criteria) {
            let name = captures.name("station").expect("matched station");
            let value =
                station_value(name.as_str()).expect("station pattern uses the station catalog");
            if station.is_some_and(|current| current != value) {
                return Err(ambiguous());
            }
            *station = Some(value);
            bound.push(name.range());
        }
    }
    let destination = destination
        .and_then(StationFilter::station_id)
        .ok_or_else(ambiguous)?;
    if (origin.is_none() && DEPARTURE_INTENT.is_match(criteria))
        || STATION_MENTION
            .find_iter(criteria)
            .any(|term| !bound.contains(&term.range()))
    {
        return Err(ambiguous());
    }
    Ok((origin, destination))
}

type DateRange = (Option<NaiveDate>, Option<NaiveDate>);

fn date_range(text: &str) -> Result<Option<DateRange>, Interpretation> {
    let invalid = || {
        clarify(
            "Which date range should I use? Enter calendar dates such as June 1–14 or 2026-06-01 through 2026-06-14.",
        )
    };
    let dates: Vec<_> = ISO
        .find_iter(text)
        .map(|date| NaiveDate::parse_from_str(date.as_str(), "%Y-%m-%d"))
        .collect::<Result<_, _>>()
        .map_err(|_| invalid())?;
    match dates.as_slice() {
        [from, to] if from <= to => return Ok(Some((Some(*from), Some(*to)))),
        [date] if text.contains("through") || text.contains("before") || text.contains("until") => {
            return Ok(Some((None, Some(*date))));
        }
        [date] if text.contains("from ") || text.contains("after") || text.contains("since") => {
            return Ok(Some((Some(*date), None)));
        }
        [date] => return Ok(Some((Some(*date), Some(*date)))),
        [] => {}
        _ => return Err(invalid()),
    }
    let Some(parts) = MONTH.captures(text) else {
        return Ok(None);
    };
    let month = [
        "january",
        "february",
        "march",
        "april",
        "may",
        "june",
        "july",
        "august",
        "september",
        "october",
        "november",
        "december",
    ]
    .iter()
    .position(|name| *name == &parts[1])
    .expect("known month") as u32
        + 1;
    let end_of_month = NaiveDate::from_ymd_opt(2026 + i32::from(month == 12), month % 12 + 1, 1)
        .expect("valid month")
        .checked_sub_days(Days::new(1))
        .expect("valid preceding day");
    let from_day = parts.get(2).and_then(|m| m.as_str().parse().ok());
    let to_day = parts.get(3).and_then(|m| m.as_str().parse().ok());
    let from = NaiveDate::from_ymd_opt(2026, month, from_day.unwrap_or(1)).ok_or_else(invalid)?;
    let to = if let Some(day) = to_day {
        NaiveDate::from_ymd_opt(2026, month, day).ok_or_else(invalid)?
    } else if from_day.is_some() {
        from
    } else {
        end_of_month
    };
    if from > to {
        return Err(invalid());
    }
    Ok(Some((Some(from), Some(to))))
}
