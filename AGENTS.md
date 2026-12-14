# Firestore change requirements

Whenever a change adds or modifies any Firestore access (reads, writes, queries, batches, transactions, collections, fields, or indexes), update `firestore.rules` and `firestore.rules.md` in the same change and keep the complete ruleset in the Markdown file identical to `firestore.rules`. The Markdown file must remain ready to paste into the Firebase Console.

For every Firestore-access change, document the Rules Playground test cases (actor, operation, path, body, expected allow/deny), any required composite indexes as Firebase Console steps, and the access-call count for batches and transactions.

Do not consider a Firestore-touching task finished until both rules files and these required details are updated.

Rules are published manually by the repository owner. Never edit rules in the Firebase Console, run Firebase CLI, or touch the owner's Firestore data.
