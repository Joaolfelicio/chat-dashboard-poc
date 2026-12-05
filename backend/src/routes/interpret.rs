use axum::{
    Json,
    extract::{Request, State},
};

use crate::{
    assistant::{self, actions::Interpretation},
    error::{ApiError, json_body},
    router::AppState,
};

pub async fn interpret(
    State(state): State<AppState>,
    request: Request,
) -> Result<Json<Interpretation>, ApiError> {
    let input = json_body(request).await?;
    Ok(Json(
        assistant::interpret(state.assistant.as_ref(), input)
            .await?
            .interpretation,
    ))
}
