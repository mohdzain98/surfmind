# Chrome Web Store listing — SurfMind - Smarter Browsing

Last updated January 1, 2027

## Store listing

**Short description**

Find pages from your history and bookmarks, switch to open tabs and locate downloads from the Chrome side panel.

**Detailed description**

Search for a page you remember by topic. Standard mode gives you an answer with links to the pages it used. Fast mode takes you straight to matching pages.

Use Combined search to look through history and bookmarks together. In Settings, you can enable open and recently closed tabs, your Reading List and downloaded file names. These local matches appear in every search. Switch to a tab, restore a closed one or reveal a download in its folder.

Badges on results show which pages are open, in your Reading List or linked to a download. These checks run on your device. SurfMind sends your search query to its service for history and bookmark search. Starring a page saves it to SurfMind.

Link browsers with a one-time code to search shared history and bookmarks. Manage your saved data and optional sources in Settings.

**Single purpose**

Help people find and revisit pages and files from their own browsing activity.

## Graphics and assets

The manifest uses the 16, 32, 48 and 128 px PNG icons in `public/`. Refresh the search, Saved links and Settings screenshots for 1.12.1 in light and dark mode. Use a test profile with sample pages and file names.

## Permissions justification

| Permission               | Purpose                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------- |
| `storage`                | Keep browser preferences, a browser identifier and the local browsing index.                      |
| `unlimitedStorage`       | Keep extracted page sections and content-filter lists when they exceed the default storage quota. |
| `webNavigation`          | Detect page visits for the searchable history.                                                    |
| `bookmarks`              | Read saved pages and folders for bookmark search and detect changes for sync.                     |
| `alarms`                 | Schedule background sync and content-filter updates.                                              |
| `sidePanel`              | Display search, results and settings alongside the current page.                                  |
| `<all_urls>`             | Extract text from visited pages across sites and retrieve content for bookmarked pages.           |
| `tabs` (optional)        | Match titles and URLs of open tabs and focus a selected tab.                                      |
| `sessions` (optional)    | Find recently closed tabs and restore the one the user selects.                                   |
| `readingList` (optional) | Search saved reading entries and filter by read status.                                           |
| `downloads` (optional)   | Match file names and source domains and show a chosen file in its folder.                         |

## Privacy and data use

SurfMind sends browsing and bookmark data, search queries and a browser identifier to its service for sync and search. Optional sources are off by default. When enabled, SurfMind reads these records in memory for each search and keeps only your preferences. Local matches and badges stay out of server requests, generated answers and recent searches. The extension checks page addresses and titles on the device and checks download and referrer domains against its local blocklists.

Choosing a star on a tab or Reading List result saves that page's URL, title and originating query to SurfMind. Downloads have no save action. Clear All Data resets optional sources on the current browser.

## Privacy policy and support

- [Privacy policy](https://surfmind.docschat.in/privacy)
- [Support](https://surfmind.docschat.in/contact)
- [Homepage](https://surfmind.docschat.in/)

## Version history

| Version                 | Date              | Changes                                                                                              |
| ----------------------- | ----------------- | ---------------------------------------------------------------------------------------------------- |
| 1.12.1 (in development) | January 1, 2027   | Added automatic dark mode, aligned local result icons and improved Saved link titles.                |
| 1.12.0                  | December 26, 2026 | Added optional local sources in Settings, grouped matches and local badges across all search scopes. |
