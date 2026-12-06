use std::{future::Future, pin::Pin};

use crate::error::ApiError;

pub type RepositoryFuture<'a, T> = Pin<Box<dyn Future<Output = Result<T, ApiError>> + Send + 'a>>;
