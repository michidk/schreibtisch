# Interface conventions

- Use the shared shadcn/Base UI components for selects, menus, dialogs, tooltips,
  and other interactive controls wherever available. Do not introduce native
  `<select>` menus or browser alert/confirm/prompt dialogs. Use `SelectField`
  for simple labeled choices so popup styling and keyboard behavior stay consistent.

- Give every icon-only action an accessible name and a tooltip explaining what
  it does. Add a short explanation for actions whose effect is not obvious,
  including actions with text labels. Use an action name such as "Show context
  sidebar" instead of a vague label such as "Toggle sidebar".
- Use `IconButton` for standalone icon actions and `ActionTooltip` around existing
  links, text buttons, and menu triggers. Compose with the existing control so
  there is one interactive element, never a button inside a button.
- Use the shared Base UI tooltip for help on hover and keyboard focus. Keep help
  concise, explain consequences or scope when useful, and show shortcuts only
  when implemented. Do not rely on native HTML `title` tooltips for action help.
- Help surfaces must use the app's theme tokens, matching popover background,
  foreground, border, corner radius, and typography in both light and dark mode.
  Avoid inverted bright tooltips in dark mode and one-off colors or styling.
  Keep them within the viewport and respect reduced-motion preferences.
- Keep tooltips informational. Use a popover or dialog when content contains
  interactive controls or requires deliberate reading. Tooltips supplement clear
  labels and confirmations; essential instructions must remain visible.

# Responsive interface requirements

- Every UI change must work on phones, tablets, and desktop. Design for a 320px
  viewport first, then adapt to larger screens. Check at 320px, 390px, 768px,
  1024px, and desktop widths, including short landscape viewports.
- Keep the writing area usable without open sidebars. Below 1024px, use the
  shared `ResponsivePanel` drawers for documents, context, and settings
  navigation. Open at most one writing drawer at a time. Preserve document
  buffers and server-side AI work when navigation panels close.
- Use touch targets of at least 44px on coarse pointers. Keep text inputs at
  least 16px on phones to avoid browser zoom. Do not rely on hover, right-click,
  or keyboard shortcuts as the only way to perform an action.
- Fit toolbars, forms, dialogs, tables, history, and images to the available
  width. Wrap or provide deliberate internal scrolling; never crop controls or
  allow page-level horizontal overflow. Keep the document centered and collapse
  margin annotations to popovers when space is limited.
- Account for dynamic viewport height, safe-area insets, and the on-screen
  keyboard. Only intended panels should scroll. Long titles, URLs, Markdown,
  error messages, and empty states must remain usable in both themes.
- Validate responsive changes with type/build checks and the available layout
  verification tools. Report which sizes and interactions were actually checked;
  never claim mobile browser or device testing based on a build alone.
