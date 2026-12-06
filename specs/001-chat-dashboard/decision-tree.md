# How Microsoft Decision handles a chat request

The Rust app defines the allowed operations and their arguments. Microsoft
Decision returns a typed choice for each clause. The browser applies the
validated operations to the chat that sent the request.

```mermaid
flowchart TD
    A["Message, recent chat, and dashboard state"] --> B{"Valid input and dashboard state?"}
    B -- "No" --> ERR["Return a request error"]
    B -- "Yes" --> C{"Local rule resolves the request?"}
    C -- "Clarify or decline" --> STAY["Reply in chat and preserve the view"]
    C -- "Exact action, such as clearing the active day filter" --> V
    C -- "Needs interpretation" --> D["Split into clauses"]
    D --> E{"Within the clause limit?"}
    E -- "No" --> STAY
    E -- "Yes" --> A1{"Dashboard attached?"}
    A1 -- "Yes" --> P["Offer supported operations, clarify, and unsupported"]
    A1 -- "No" --> P0["Offer clarify and unsupported"]
    P --> F["Decision selects a choice for each clause"]
    P0 --> F
    F --> G{"Each choice valid and actionable?"}
    G -- "Clarify or unsupported" --> STAY
    G -- "Invalid provider response" --> ERR
    G -- "Allowed actions" --> H["Resolve relative pages and simulate changes in order"]
    H -- "Invalid intermediate state" --> STAY
    H -- "Valid sequence" --> V{"Pass shared action validation?"}
    V -- "No" --> ERR
    V -- "Yes" --> W["Prepare the update for the originating chat"]
    W --> Q["Run any needed dashboard QUERY or trip details read"]
    Q --> K{"Reads succeeded and chat state is current?"}
    K -- "No" --> R["Show feedback and preserve the view"]
    K -- "Yes" --> COMMIT["Commit the updates together"]
```

An unattached chat can receive clarification or an unsupported response.
Dashboard updates require an attached view. During a relative paging request,
the result of earlier actions determines the page. A preceding sort resets the
page to one.

## Where the AI is used

This is a workflow that combines code, a classifier, and tools. The app owns
the allowed actions and their arguments. Decision chooses between the actions
offered for the current clauses. The app checks those choices and reads real
results from the dashboard API.

Some requests can be resolved locally. “Reopen that trip” uses the last
successfully opened trip ID from this chat. The app fetches its details again
when the drawer is closed. For “Show trips arriving at Union,” the app
offers Decision a filter with `destinationStation: union`. “Show trips from
Market to Union” offers a single patch with `station: market` for departure
and `destinationStation: union` for arrival. The dashboard query applies
both conditions to each trip. If a station is unknown or the destination is
ambiguous, the app asks for clarification before sending a model request.

The saved trip ID is conversation state. A response cache would save and reuse
an earlier answer for a later request. The evaluation tracks which paths
resolved locally and which model calls returned token usage.

[Microsoft Decision API](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-microsoft-decision) ·
[Anthropic on routing and workflows](https://www.anthropic.com/research/building-effective-agents) ·
[OpenAI function calling](https://platform.openai.com/docs/guides/function-calling)

[Evaluation suites and results](evals.md)
