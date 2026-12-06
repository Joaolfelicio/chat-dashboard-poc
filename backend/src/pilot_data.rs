use std::collections::{BTreeMap, btree_map::Entry};

use serde::Serialize;
use serde_json::Value;
use tokio::task::JoinSet;

use crate::{
    analytics::{
        AdoptionEvent,
        report::{AdoptionReport, summarize},
    },
    cosmos::{CosmosClient, SqlQuery},
    trips::{DATASET_ID, cosmos::hosted_trip_document, fixture::FixtureRepository},
};

const TRIPS: &str = "trips";
const CONCURRENT_CREATES: usize = 4;

pub async fn seed_trips(client: &CosmosClient, database: &str) -> Result<SeedReport, String> {
    let fixture = FixtureRepository::load().map_err(str::to_owned)?;
    let dataset = fixture.dataset().map_err(|err| err.to_string())?;
    let mut expected = BTreeMap::new();
    for trip in &dataset.trips {
        let document = hosted_trip_document(dataset, trip).map_err(|err| err.to_string())?;
        let id = trip.id.to_string();
        if expected.insert(id, document).is_some() {
            return Err("Duplicate fixture trip ID".into());
        }
    }
    let existing = documents(client, database).await?;
    verify_documents(&expected, &existing)?;
    let missing = expected
        .iter()
        .filter(|(id, _)| !existing.contains_key(*id));
    let mut created = 0;
    let mut work = JoinSet::new();
    for (id, document) in missing {
        let (client, database, id, document) = (
            client.clone(),
            database.to_owned(),
            id.clone(),
            document.clone(),
        );
        work.spawn(async move {
            if client
                .create(&database, TRIPS, DATASET_ID, &document)
                .await
                .map_err(|err| err.to_string())?
            {
                return Ok(true);
            }
            let previous = client
                .read::<Value>(&database, TRIPS, DATASET_ID, &id)
                .await
                .map_err(|err| err.to_string())?;
            match previous {
                Some(record) if matches_document(&document, &record) => Ok(false),
                _ => Err(format!(
                    "Conflicting stored trip {id} in immutable dataset {DATASET_ID}"
                )),
            }
        });
        if work.len() >= CONCURRENT_CREATES {
            created += usize::from(
                work.join_next()
                    .await
                    .expect("create started")
                    .map_err(|err| err.to_string())??,
            );
        }
    }
    while let Some(result) = work.join_next().await {
        created += usize::from(result.map_err(|err| err.to_string())??);
    }
    // Read the resulting partition again so a successful seed proves the exact ID set and content.
    let final_documents = documents(client, database).await?;
    verify_documents(&expected, &final_documents)?;
    if final_documents.len() != expected.len() {
        return Err(format!(
            "Expected {} verified trips, found {}",
            expected.len(),
            final_documents.len()
        ));
    }
    Ok(SeedReport {
        dataset_id: DATASET_ID,
        verified: expected.len(),
        created,
    })
}

async fn documents(
    client: &CosmosClient,
    database: &str,
) -> Result<BTreeMap<String, Value>, String> {
    let query =
        SqlQuery::new("SELECT * FROM c WHERE c.datasetId = @dataset").bind("@dataset", DATASET_ID);
    let docs = client
        .query::<Value>(database, TRIPS, DATASET_ID, &query)
        .await
        .map_err(|err| err.to_string())?;
    let mut by_id = BTreeMap::new();
    for doc in docs {
        let id = doc["id"]
            .as_str()
            .ok_or("Stored trip has no document ID")?
            .to_owned();
        match by_id.entry(id) {
            Entry::Vacant(slot) => {
                slot.insert(doc);
            }
            Entry::Occupied(_) => return Err("Duplicate stored trip ID".into()),
        }
    }
    Ok(by_id)
}

fn verify_documents(
    expected: &BTreeMap<String, Value>,
    existing: &BTreeMap<String, Value>,
) -> Result<(), String> {
    for (id, record) in existing {
        if !expected
            .get(id)
            .is_some_and(|doc| matches_document(doc, record))
        {
            return Err(format!(
                "Conflicting stored trip {id} in immutable dataset {DATASET_ID}"
            ));
        }
    }
    Ok(())
}

fn matches_document(expected: &Value, record: &Value) -> bool {
    let mut record = record.clone();
    let Some(fields) = record.as_object_mut() else {
        return false;
    };
    for field in ["_rid", "_self", "_etag", "_attachments", "_ts"] {
        fields.remove(field);
    }
    // Cosmos may return a whole-valued JSON number without its fractional spelling.
    if fields.get("distanceKm").and_then(Value::as_f64) == expected["distanceKm"].as_f64() {
        fields.insert("distanceKm".into(), expected["distanceKm"].clone());
    }
    &record == expected
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeedReport {
    pub dataset_id: &'static str,
    pub verified: usize,
    pub created: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationalReport {
    pub total: AdoptionReport,
    pub by_utc_date: BTreeMap<String, AdoptionReport>,
    pub chat_suggestion_attribution: SuggestionAttribution,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SuggestionAttribution {
    from_suggestion: usize,
    typed: usize,
    unknown: usize,
}

pub fn operational_report(events: &[AdoptionEvent]) -> OperationalReport {
    use crate::analytics::Source;
    let mut by_date: BTreeMap<String, Vec<_>> = BTreeMap::new();
    let mut attribution = SuggestionAttribution {
        from_suggestion: 0,
        typed: 0,
        unknown: 0,
    };
    for event in events {
        by_date
            .entry(event.occurred_at.to_utc().date_naive().to_string())
            .or_default()
            .push(event);
        if event.source == Source::Chat {
            match event.from_suggestion {
                Some(true) => attribution.from_suggestion += 1,
                Some(false) => attribution.typed += 1,
                None => attribution.unknown += 1,
            }
        }
    }
    OperationalReport {
        total: summarize(events.iter()),
        by_utc_date: by_date
            .into_iter()
            .map(|(date, records)| (date, summarize(records.into_iter())))
            .collect(),
        chat_suggestion_attribution: attribution,
    }
}
