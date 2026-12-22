# Menu text

When adding or changing menu text, include the translation catalogue updates in the same change. Use Lingui for visible labels, help text, options and diagnostic headings.

Run `pnpm -F @aiostreams/web i18n:extract` and review the changes to `src/locales/en-GB.po` and `src/locales/messages.pot`. Keep the English catalogue in sync and preserve existing translations. Check that every new message resolves to readable text in the production build. The Performance workflow runs `pnpm -F @aiostreams/web test`, which checks simple menu messages. Review interpolated messages, rich text and plurals separately.
