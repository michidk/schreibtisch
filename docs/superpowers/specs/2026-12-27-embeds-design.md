# YouTube and GitHub Gist embeds

Add an Embed toolbar action for inserting YouTube videos and GitHub Gists into
documents without changing ordinary URL paste behavior. Reuse Plate's installed
media-embed plugin and insertion transform, the existing dialog and tooltip
components, and the document's existing JSON/Yjs persistence.

Only recognized HTTPS provider URLs may become active embeds. YouTube uses its
privacy-enhanced player. Gists use GitHub's official embed script inside an opaque,
sandboxed iframe, never the application's document. Both retain an external source
link; unavailable/private content remains the provider's responsibility.

Embeds fit the writing column, videos retain a 16:9 aspect ratio, and long gists
scroll internally. Export uses standard Markdown links with an embed title marker
so other readers get usable links and Schreibtisch can restore embeds on import.

## Approaches

- Reuse Plate media support (chosen): existing void nodes, editing, history, and
  synchronization need no parallel implementation or additional dependency.
- Add a general-purpose embedding package: unnecessary provider surface and weight
  for two supported providers.
- Allow arbitrary HTML: rejected because scripts and iframes must not gain access
  to the application or its session.
