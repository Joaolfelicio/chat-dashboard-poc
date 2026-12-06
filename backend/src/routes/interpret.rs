use std::time::Instant;

use axum::{
    Json,
    extract::{Request, State},
    http::HeaderValue,
};

use crate::{
    assistant::{self, AssistantSource, actions::Interpretation},
    error::{ApiError, json_body},
    router::AppState,
};

pub async fn interpret(
    State(state): State<AppState>,
    request: Request,
) -> Result<([(&'static str, HeaderValue); 2], Json<Interpretation>), ApiError> {
    let input = json_body(request).await?;
    let start = Instant::now();
    let result = assistant::interpret(state.assistant.as_ref(), input).await?;
    let milliseconds = start.elapsed().as_secs_f64() * 1000.0;
    let timing =
        HeaderValue::from_str(&format!("model;dur={milliseconds:.3}")).expect("numeric duration");
    let source = match result.source {
        AssistantSource::RustRule => "rust_rule",
        AssistantSource::RustParser => "rust_parser",
        AssistantSource::Decision => "decision",
        AssistantSource::StructuredModel => "structured_model",
    };
    Ok((
        [
            ("server-timing", timing),
            ("assistant-source", HeaderValue::from_static(source)),
        ],
        Json(result.interpretation),
    ))
}
