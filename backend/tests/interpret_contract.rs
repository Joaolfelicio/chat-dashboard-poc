use std::sync::Arc;

use axum::{
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use chat_dashboard::{
    assistant::{
        AssistantProvider, InterpretRequest, ProviderFuture, interpret as interpret_request,
    },
    router,
    trips::fixture::FixtureRepository,
};
use serde_json::{Value, json};
use tower::ServiceExt;

async fn interpret(body: Value) -> (StatusCode, Value) {
    let app = router::local_app(Arc::new(FixtureRepository::load().unwrap()));
    let response = app
        .oneshot(
            Request::post("/api/assistant/interpret")
                .header("content-type", "application/json")
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let bytes = to_bytes(response.into_body(), 16_384).await.unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

fn dashboard(page: usize) -> Value {
    json!({"query":{"templateId":"bike-share","filters":{},"sort":"fixture","page":page},
        "trendMode":"line","selectedTripId":null})
}

fn body(message: &str, dashboard: Value) -> Value {
    json!({"message":message,"recentMessages":[],"dashboard":dashboard})
}

#[tokio::test]
async fn assistant_returns_typed_operations_in_the_requested_order() {
    let (status, result) = interpret(body(
        "Show weekend rides from downtown stations in June",
        dashboard(1),
    ))
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        result,
        json!({"outcome":"actions","actions":[{"kind":"set_filters","patch":{
            "dateFrom":"2026-06-01","dateTo":"2026-06-30","dayType":"weekend","station":"downtown"
        }}]})
    );

    let (_, result) = interpret(body(
        "Sort by duration descending and go to page two",
        dashboard(4),
    ))
    .await;
    assert_eq!(
        result,
        json!({"outcome":"actions","actions":[
            {"kind":"set_sort","sort":"duration_desc"},{"kind":"set_page","page":2}
        ]})
    );
    let (_, result) = interpret(body(
        "Clear all filters then go to the next page",
        dashboard(4),
    ))
    .await;
    assert_eq!(
        result,
        json!({"outcome":"actions","actions":[{"kind":"clear_filters"},{"kind":"set_page","page":2}]})
    );

    let (_, result) = interpret(body("June 1–14 and text Central", dashboard(1))).await;
    assert_eq!(
        result["actions"][0]["patch"],
        json!({"dateFrom":"2026-06-01","dateTo":"2026-06-14","text":"Central"})
    );
}

#[tokio::test]
async fn unsupported_ambiguous_and_invalid_inputs_produce_no_operations() {
    for (message, view, expected) in [
        ("Show me the busiest ones", dashboard(1), "clarify"),
        ("Write a dinner menu", dashboard(1), "unsupported"),
        ("Show June trips", Value::Null, "unsupported"),
        (
            "Sort by duration descending then write a dinner menu",
            dashboard(1),
            "unsupported",
        ),
        ("Go to page 0", dashboard(1), "clarify"),
    ] {
        let (status, result) = interpret(body(message, view)).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(result["outcome"], expected);
        assert!(result.get("actions").is_none());
        assert!(
            result["message"]
                .as_str()
                .is_some_and(|message| !message.is_empty())
        );
    }
    assert_eq!(
        interpret(body("", dashboard(1))).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        interpret(body("next page", dashboard(0))).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
}

#[tokio::test]
async fn unresolved_arrival_requests_are_rejected_before_the_provider_can_propose_actions() {
    struct UnexpectedProvider;
    impl AssistantProvider for UnexpectedProvider {
        fn interpret<'a>(&'a self, _: &'a InterpretRequest) -> ProviderFuture<'a> {
            panic!("An unsupported arrival request reached the provider");
        }
    }

    for (message, expected) in [
        ("Show trips arriving at Union or Market.", "clarify"),
        ("Show trips arriving at Union or Unknown.", "clarify"),
        ("Show rides from Unknown to Union.", "clarify"),
        (
            "Sort by duration descending, then show trips ending at Unknown.",
            "clarify",
        ),
        ("Show trips arriving anywhere except Union.", "clarify"),
    ] {
        let request = serde_json::from_value(body(message, dashboard(2))).unwrap();
        let output = interpret_request(&UnexpectedProvider, request)
            .await
            .unwrap();
        let result = serde_json::to_value(output.interpretation).unwrap();
        assert_eq!(result["outcome"], expected, "{message}");
        assert!(result.get("actions").is_none(), "{message}");
    }
}

#[tokio::test]
async fn station_roles_and_literal_searches_are_distinct() {
    for (message, patch) in [
        (
            "Show trips that departed from Union.",
            json!({"station":"union"}),
        ),
        (
            "Show only trips that arrived at Union.",
            json!({"destinationStation":"union"}),
        ),
        (
            "Show trips that started at Market and finished at Union.",
            json!({"station":"market","destinationStation":"union"}),
        ),
        (
            "Show trips from Union to Market.",
            json!({"station":"union","destinationStation":"market"}),
        ),
        (
            "Clear the arrival station filter.",
            json!({"destinationStation":null}),
        ),
        ("Set the station to Union.", json!({"station":"union"})),
        (
            "Search for “arrived at Union”",
            json!({"text":"arrived at Union"}),
        ),
        ("Search for destination", json!({"text":"destination"})),
        (
            "Search for “don’t clear the filters”",
            json!({"text":"don’t clear the filters"}),
        ),
        ("Search for wekday", json!({"text":"wekday"})),
    ] {
        let (status, result) = interpret(body(message, dashboard(1))).await;
        assert_eq!(status, StatusCode::OK, "{message}");
        assert_eq!(
            result,
            json!({"outcome":"actions","actions":[{"kind":"set_filters","patch":patch}]}),
            "{message}"
        );
    }
}

#[tokio::test]
async fn negated_and_unresolved_day_requests_return_no_actions() {
    for (message, outcome, feedback) in [
        (
            "Please don’t clear any filters yet.",
            "unsupported",
            "as it is",
        ),
        (
            "Do not sort by duration descending. Leave the dashboard exactly as it is.",
            "unsupported",
            "as it is",
        ),
        (
            "Show wekday rides from Union.",
            "clarify",
            "Which day filter",
        ),
        (
            "Sort by duration, then show wekday rides from Union.",
            "clarify",
            "Which day filter",
        ),
        (
            "Show trips from Union without weekends.",
            "clarify",
            "Which day filter",
        ),
        (
            "Keep everything except weekends.",
            "clarify",
            "That day filter isn’t active",
        ),
    ] {
        let (status, result) = interpret(body(message, dashboard(2))).await;
        assert_eq!(status, StatusCode::OK, "{message}");
        assert_eq!(result["outcome"], outcome, "{message}");
        assert!(result.get("actions").is_none(), "{message}");
        assert!(result["message"].as_str().unwrap().contains(feedback));
    }
}

#[tokio::test]
async fn removing_an_active_day_filter_clears_only_that_field() {
    let mut view = dashboard(2);
    view["query"]["filters"] = json!({"station":"downtown","dayType":"weekend","dateFrom":"2026-06-01","dateTo":"2026-06-30"});
    for message in [
        "Keep everything except weekends.",
        "Keep the station and dates, but drop the weekend filter.",
        "Drop the weekend filter.",
    ] {
        let (status, result) = interpret(body(message, view.clone())).await;
        assert_eq!(status, StatusCode::OK, "{message}");
        assert_eq!(
            result,
            json!({"outcome":"actions","actions":[{"kind":"set_filters","patch":{"dayType":null}}]}),
            "{message}"
        );
    }
}

#[tokio::test]
async fn natural_sort_paging_and_quoted_search_preserve_exact_intent() {
    for (message, view, action) in [
        (
            "Put the longest rides at the top.",
            dashboard(3),
            json!({"kind":"set_sort","sort":"duration_desc"}),
        ),
        (
            "Shortest trips first, please.",
            dashboard(1),
            json!({"kind":"set_sort","sort":"duration_asc"}),
        ),
        (
            "Back one page and keep everything else.",
            dashboard(3),
            json!({"kind":"set_page","page":2}),
        ),
        (
            "Could you search for ‘Market’ in the trip table?",
            dashboard(1),
            json!({"kind":"set_filters","patch":{"text":"Market"}}),
        ),
        (
            "Search for “Market then Union”.",
            dashboard(1),
            json!({"kind":"set_filters","patch":{"text":"Market then Union"}}),
        ),
        (
            "Search for 'back one page'.",
            dashboard(3),
            json!({"kind":"set_filters","patch":{"text":"back one page"}}),
        ),
    ] {
        let (status, result) = interpret(body(message, view)).await;
        assert_eq!(status, StatusCode::OK, "{message}");
        assert_eq!(
            result,
            json!({"outcome":"actions","actions":[action]}),
            "{message}"
        );
    }

    let (_, result) = interpret(body(
        "Sort by duration descending, then back a page.",
        dashboard(3),
    ))
    .await;
    assert_eq!(result["outcome"], "clarify");
    assert!(result.get("actions").is_none());
}

#[tokio::test]
async fn ordinal_and_directional_phrasing_build_correct_typed_actions() {
    for (message, expected) in [
        (
            "Jump straight to the fourth page.",
            json!({"kind":"set_page","page":4}),
        ),
        (
            "Order the rides from longest to shortest.",
            json!({"kind":"set_sort","sort":"duration_desc"}),
        ),
        (
            "Rank trips from shortest to longest.",
            json!({"kind":"set_sort","sort":"duration_asc"}),
        ),
    ] {
        let (status, response) = interpret(body(message, dashboard(2))).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(response["actions"], json!([expected]), "{message}");
    }
}

#[tokio::test]
async fn reopening_requires_structured_trip_context() {
    let mut view = dashboard(1);
    view["lastOpenedTripId"] = json!(984);
    let (_, response) = interpret(body("Reopen that trip.", view)).await;
    assert_eq!(
        response["actions"],
        json!([{"kind":"open_trip","tripId":984}])
    );
    let (_, response) = interpret(json!({
        "message":"Reopen that trip.",
        "dashboard":dashboard(1),
        "recentMessages":[{"role":"assistant","text":"Trip #984 is open."}]
    }))
    .await;
    assert_eq!(response["outcome"], "clarify");
    assert!(response.get("actions").is_none());
}

#[tokio::test]
async fn day_of_week_follow_ups_patch_only_the_named_day() {
    let mut view = dashboard(2);
    view["query"]["filters"] = json!({"station":"market","dayOfWeek":"monday"});
    for (message, expected) in [
        (
            "And only on Fridays",
            json!({"outcome":"actions","actions":[{"kind":"set_filters","patch":{"dayOfWeek":"friday"}}]}),
        ),
        (
            "Clear the day-of-week filter",
            json!({"outcome":"actions","actions":[{"kind":"set_filters","patch":{"dayOfWeek":null}}]}),
        ),
        (
            "Search for “Monday”",
            json!({"outcome":"actions","actions":[{"kind":"set_filters","patch":{"text":"Monday"}}]}),
        ),
    ] {
        let (status, result) = interpret(body(message, view.clone())).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(result, expected, "{message}");
    }

    for (message, expected) in [
        ("Only Monday or Friday", "clarify"),
        ("Only last Monday", "clarify"),
        ("Exclude Mondays", "clarify"),
        ("Don’t include Mondays", "clarify"),
        ("And Fridays too", "clarify"),
    ] {
        let (status, result) = interpret(body(message, view.clone())).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(result["outcome"], expected, "{message}");
        assert!(result.get("actions").is_none(), "{message}");
    }
}

#[tokio::test]
async fn adding_a_named_day_to_weekends_preserves_the_view() {
    let mut view = dashboard(1);
    view["query"]["filters"] = json!({"station":"union","dayType":"weekend"});
    let (status, result) = interpret(body("And Fridays too.", view)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(result["outcome"], "clarify");
    assert!(result.get("actions").is_none());
}

#[tokio::test]
async fn longest_trip_action_resolves_across_the_entire_filtered_view() {
    let mut view = dashboard(3);
    view["query"]["filters"] = json!({"station":"market","dayOfWeek":"monday"});
    for message in [
        "Open the trip with longest duration",
        "Open the longest ride.",
        "Can I see the trip that took the most time?",
    ] {
        let (status, result) = interpret(body(message, view.clone())).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            result,
            json!({"outcome":"actions","actions":[{"kind":"open_trip","tripId":70}]}),
            "{message}",
        );
    }
    let (_, result) = interpret(body("How long was the longest ride?", view.clone())).await;
    assert_ne!(result["outcome"], "actions");
    assert!(result.get("actions").is_none());

    let (_, result) = interpret(body("Clear all filters, then open the longest trip.", view)).await;
    assert_eq!(result["outcome"], "clarify");
    assert!(result["message"].as_str().unwrap().contains("#402"));
    assert!(result["message"].as_str().unwrap().contains("#670"));
    assert!(result.get("actions").is_none());

    let mut empty = dashboard(1);
    empty["query"]["filters"] = json!({"text":"nothing-matches-this"});
    let (status, result) = interpret(body("Open the longest trip", empty)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(result["outcome"], "clarify");
    assert!(result.get("actions").is_none());
}

#[tokio::test]
async fn lookup_combines_route_and_exact_duration_without_patching_the_dashboard() {
    for (message, trip_id) in [
        (
            "Open the trip from Market to Union that took 19 minutes.",
            729,
        ),
        (
            "Can you open the Market to Union ride that took 19 minutes?",
            729,
        ),
        (
            "Open the trip from Market to Union that took 1 hour and 10 minutes.",
            984,
        ),
        ("Open the 19-minute trip from Market to Union.", 729),
        ("Pull up the longest ride that ended at Union.", 984),
        (
            "Open the trip from Union to Market that took 18 minutes.",
            238,
        ),
    ] {
        let (status, result) = interpret(body(message, dashboard(3))).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            result,
            json!({"outcome":"actions","actions":[{"kind":"open_trip","tripId":trip_id}]}),
            "{message}"
        );
    }

    for (message, feedback) in [
        (
            "Can you open the Market to Union ride that took 18 minutes?",
            "No trips matched",
        ),
        (
            "Open the trip from Market to Union that took 7 minutes",
            "Multiple trips match",
        ),
        (
            "Open that Market trip.",
            "Enter the departure or arrival station",
        ),
        (
            "I’m looking for that short ride from Union to Market, around five minutes.",
            "exact duration",
        ),
        (
            "Show me the Market to Union rides under 20 minutes.",
            "minimum duration",
        ),
    ] {
        let (status, result) = interpret(body(message, dashboard(3))).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(result["outcome"], "clarify", "{message}");
        assert!(
            result["message"].as_str().unwrap().contains(feedback),
            "{message}: {result}"
        );
        assert!(result.get("actions").is_none(), "{message}");
    }
}

#[tokio::test]
async fn answers_use_current_filters_or_read_a_separate_scope() {
    let mut view = dashboard(3);
    view["query"]["filters"] = json!({"station":"market","dayOfWeek":"monday"});
    for (prompt, count, scope) in [
        (
            "How many rides are in this view?",
            "21 trips matched.",
            "current filters",
        ),
        (
            "And how many of those were on Monday?",
            "21 trips matched.",
            "current filters",
        ),
        (
            "How many trips are there across all trips?",
            "996 trips matched.",
            "Across all trips",
        ),
        (
            "How many trips went from Market to Union in June?",
            "14 trips matched.",
            "2026-06-01 through 2026-06-30",
        ),
    ] {
        let request_view = if prompt.contains("June") || prompt.contains("all trips") {
            let mut different_view = dashboard(2);
            different_view["query"]["filters"] =
                json!({"station":"union","dateFrom":"2026-04-06","dateTo":"2026-04-30"});
            different_view
        } else {
            view.clone()
        };
        let (status, reply) = interpret(body(prompt, request_view)).await;
        assert_eq!(status, StatusCode::OK, "{prompt}: {reply}");
        assert_eq!(reply["outcome"], "answer", "{prompt}: {reply}");
        let message = reply["message"].as_str().unwrap();
        assert!(
            message.contains(count) && message.contains(scope),
            "{prompt}: {reply}"
        );
        assert!(reply.get("actions").is_none());
    }
}

#[tokio::test]
async fn read_only_rankings_and_comparisons_are_bounded() {
    let mut view = dashboard(3);
    view["query"]["filters"] = json!({"station":"market","dayOfWeek":"monday"});
    let (_, ranked) = interpret(body(
        "What are the three longest trips in this view?",
        view.clone(),
    ))
    .await;
    assert_eq!(ranked["rankedTripIds"], json!([70, 69, 522]), "{ranked}");
    assert!(
        ranked["message"]
            .as_str()
            .unwrap()
            .contains("Trip #69 · 51 min")
    );
    let (_, conflict) = interpret(body(
        "How many trips from Union in this view?",
        view.clone(),
    ))
    .await;
    assert_eq!(conflict["outcome"], "clarify");
    assert!(
        conflict["message"]
            .as_str()
            .unwrap()
            .contains("conflict with this view")
    );
    let mut empty = dashboard(1);
    empty["query"]["filters"] = json!({"text":"no matching trip"});
    let (_, empty_rank) = interpret(body(
        "What was the longest trip in this view?",
        empty.clone(),
    ))
    .await;
    assert!(
        empty_rank["message"]
            .as_str()
            .unwrap()
            .contains("No trips matched.")
    );
    assert!(empty_rank.get("rankedTripIds").is_none());
    let (_, tied) = interpret(body(
        "Were there more trips on weekdays or weekends?",
        empty,
    ))
    .await;
    assert!(
        tied["message"]
            .as_str()
            .unwrap()
            .contains("tied at 0 trips each")
    );
    view["rankedTripIds"] = ranked["rankedTripIds"].clone();
    let (_, opened) = interpret(body("Open the second one.", view)).await;
    assert_eq!(
        opened,
        json!({"outcome":"actions","actions":[{"kind":"open_trip","tripId":69}]})
    );

    let mut june = dashboard(2);
    june["query"]["filters"] = json!({"dateFrom":"2026-06-01","dateTo":"2026-06-30"});
    for (prompt, expected) in [
        (
            "For these dates, how many rides ended at Union on weekends?",
            "21 trips matched.",
        ),
        (
            "Did more rides start at Market or Union on Saturdays? By how many?",
            "Market had 9 trips. Union had 12 trips. Union had 3 more.",
        ),
        (
            "Were there more trips on weekdays or weekends?",
            "Weekdays had 256 trips. Weekends had 132 trips. Weekdays had 124 more.",
        ),
    ] {
        let (_, reply) = interpret(body(prompt, june.clone())).await;
        assert_eq!(reply["outcome"], "answer", "{prompt}: {reply}");
        assert!(
            reply["message"].as_str().unwrap().contains(expected),
            "{reply}"
        );
        assert!(
            reply["message"]
                .as_str()
                .unwrap()
                .contains("2026-06-01 through 2026-06-30"),
            "{reply}"
        );
    }
    for prompt in [
        "What are the top 20 longest trips?",
        "Was Market busier than Union?",
        "Which station had the most delays?",
        "Sort by duration descending, then count the rides in this view.",
        "Filter to Market and how many trips were on Monday?",
        "How many trips involved Union or Market?",
    ] {
        let (_, reply) = interpret(body(prompt, june.clone())).await;
        assert!(
            matches!(reply["outcome"].as_str(), Some("clarify" | "unsupported")),
            "{prompt}: {reply}"
        );
    }
}
