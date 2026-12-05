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

[Evaluation suites and results](evals.md)
