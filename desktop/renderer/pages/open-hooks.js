// Where a card that is only shown for some state registers how to show itself before openSetting() opens it (Always on's two ways: always-on-choice.js). A leaf module: settings.js reads it, the card registers in it, so neither imports the other.
export const beforeOpen = {};
// What a Settings section reads when it opens (Employers & job boards' table, registered by nav.js): settingsPage() calls it on every way in.
export const onSettingsPage = {};
