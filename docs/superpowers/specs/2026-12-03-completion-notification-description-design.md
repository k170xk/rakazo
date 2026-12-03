# Completion notification descriptions

## What

When a bot or agent finishes work that already sends a completion notification, the notification describes that work. The title stays `{Name} finished`. The body is the opening of the reply prepared at the end of the run. The open app and the lock-screen push show the same words.

Questions, approvals, takeovers, and failures stay on their current generic lines.

## Why

Production notifications for finished work say only "Work completed". The run already prepares a short opening of the reply and passes it in, and the notifier throws that text away before the notification is stored.

## Behaviour

- Title: `{Name} finished`, using the bot's stored name. An empty name uses "Agent", as it does today.
- Body: the completion body the caller already passed, run through the existing preview helper. That helper removes Markdown first, then keeps at most 180 characters without splitting a character in two. The result is then trimmed. If nothing remains, the body is `Work completed`.
- The same stored title and body are what the in-app alert and the push notification send. There is no second copy for the lock screen.
- A reply that opens with filler is shown that way. The notification does not rewrite the reply into a separate summary.
- File names, addresses, and other details appear only when they are already in that reply opening. Secrets are removed by the run before it builds the preview. This change does not add another secret pass.
- Help, approval, takeover, and failure notifications ignore the caller's body. They stay:
  - Help: "Question waiting"
  - Approval: "Approval needed"
  - Takeover: "Something needs attention"
  - Failure: "Something needs attention"

## What does not change

- Which runs send a finish notice. Background runs, continuations, muted bots, and empty replies stay silent, as they do today.
- A helper that only reports back to its parent does not gain a new notification. If that helper's own run already notifies the user, its notice uses its own reply opening.
- No new setting, column, provider, or model call.
- No change to the consent invitation or the Notifications settings copy.

## Flow

1. The finishing run builds the reply text, redacts secrets, and sets the completion notification body to the existing preview.
2. `notifyRun` stores an intent. For `completion`, the title comes from the safe title and the body is that preview passed through the preview helper again, with the empty fallback above. Every other kind keeps today's safe title and body.
3. Delivery sends the stored intent to the in-app alert and to push. It does not rebuild the description.

## Tests

- A completion intent stores the prepared reply opening as its body, and `{Name} finished` as its title.
- A completion body that is empty, only whitespace, or only formatting stores `Work completed`.
- A long Markdown completion body is stored as plain text of at most 180 characters.
- Help, approval, failure, and takeover intents keep their generic bodies when the caller passed a detailed body.

## Out of scope

- Rewriting the reply into a one-line outcome.
- Showing the description only inside the app.
- Putting question text, failure reasons, or takeover reasons on the notification.
