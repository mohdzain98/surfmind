import type { UserContextValue } from "../types";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import Popup from "../components/Popup";
import { userContext } from "../context/userContext";
import { getSyncPageCounts } from "../services/syncApi";
import { readLocalPageCounts } from "../services/pageCounts";

jest.mock("../services/syncApi", () => ({
  getSyncPageCounts: jest.fn(),
}));
jest.mock("../services/pageCounts", () => {
  const actual = jest.requireActual("../services/pageCounts");
  return {
    ...actual,
    readLocalPageCounts: jest.fn(),
  };
});

jest.mock("../components/Bookmarks", () => () => <div>Bookmarks view</div>);
jest.mock("../components/Combined", () => () => <div>Combined view</div>);
jest.mock("../components/RecentSearches", () => () => (
  <div data-testid="recent-searches">Recent searches</div>
));
jest.mock(
  "../components/SourceCard",
  () =>
    ({ onOpen }: { onOpen?: () => void }) => (
      <button type="button" onClick={onOpen}>
        Source card
      </button>
    )
);
jest.mock("../components/SyncSettings", () => () => <div>Settings view</div>);
jest.mock("../components/PrivacySettings", () => () => <div>Privacy view</div>);
jest.mock("../components/SavedHistory", () => () => (
  <div>Saved history view</div>
));
jest.mock(
  "../components/SavedBookmarks",
  () =>
    ({ onSearchFolder }: { onSearchFolder: (folder: string) => void }) => (
      <div>
        Saved bookmarks view
        <button
          type="button"
          onClick={() => onSearchFolder("Bookmarks bar / Work")}
        >
          Search saved folder
        </button>
      </div>
    )
);

const baseState = {
  activeTab: "history",
  query: "",
  head: "",
  parsed: { summary: "", url: null },
  loading: false,
  histLoader: false,
  disable: false,
  noti: "",
  docs: [],
  userId: "browser-123",
  updateFlag: true,
  updateNotice: null,
  updateReady: true,
  updateVersion: "1.80.0",
  syncing: false,
  step: null,
  finalReceived: false,
  searchMode: "standard",
  fastStrictness: "balanced",
  fastMaxResults: 5,
  resultMode: null,
  resultFastStrictness: null,
  fastNoMatch: false,
};

const renderPopup = (stateOverrides = {}) => {
  const value = {
    state: { ...baseState, ...stateOverrides },
    setState: jest.fn(),
    initializePopup: jest.fn(),
    searchStream: jest.fn(),
    refreshAfterPairing: jest.fn(),
  };
  const result = render(
    <userContext.Provider value={value as unknown as UserContextValue}>
      <Popup prop={{ host: "https://api.example.com/v1" }} />
    </userContext.Provider>
  );
  return { ...result, value };
};

beforeEach(() => {
  (readLocalPageCounts as jest.Mock).mockImplementation(
    () => new Promise(() => {})
  );
  (getSyncPageCounts as jest.Mock).mockImplementation(
    () => new Promise(() => {})
  );
  global.chrome = {
    runtime: {
      sendMessage: jest.fn(),
    },
    tabs: {
      create: jest.fn(),
    },
    storage: {
      local: {
        get: jest.fn().mockResolvedValue({
          crossBrowserSyncStatus: { isLinked: true, browserCount: 2 },
        }),
        set: jest.fn().mockResolvedValue(undefined),
        remove: jest.fn().mockResolvedValue(undefined),
      },
      onChanged: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
    },
  } as unknown as typeof chrome;
});

test("the 1.12 update links directly to local sources", async () => {
  Object.assign(chrome, {
    permissions: {
      contains: jest.fn().mockResolvedValue(true),
      onRemoved: { addListener: jest.fn(), removeListener: jest.fn() },
    },
    downloads: { search: jest.fn() },
  });
  renderPopup({
    updateNotice: "major",
    updateFlag: false,
    localSourcesNew: true,
    updateVersion: "1.120.0",
  });
  expect(screen.getByText("Search More of This Browser")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Choose sources" }));
  await waitFor(() =>
    expect(chrome.storage.local.remove).toHaveBeenCalledWith(
      "sm-local-sources-new"
    )
  );
  expect(chrome.storage.local.set).toHaveBeenCalledWith(
    expect.objectContaining({ "sm-last-seen-version": "1.120.0" })
  );
});

test("the new badge points to Settings after the update is dismissed", () => {
  renderPopup({ localSourcesNew: true, updateVersion: "1.120.0" });
  expect(
    screen.getByRole("button", { name: "Open settings" })
  ).toHaveTextContent("NEW");
  expect(
    screen.getByRole("button", { name: "Open saved links" })
  ).not.toHaveTextContent("NEW");
});

test("local source settings open separately and update the subtitle on return", async () => {
  const stored: Record<string, unknown> = {};
  (chrome.storage.local.get as jest.Mock).mockResolvedValue(stored);
  (chrome.storage.local.set as jest.Mock).mockImplementation(async (values) => {
    Object.assign(stored, values);
  });
  Object.assign(chrome, {
    permissions: {
      request: jest.fn().mockResolvedValue(true),
      contains: jest.fn().mockResolvedValue(true),
      onRemoved: { addListener: jest.fn(), removeListener: jest.fn() },
    },
    readingList: { query: jest.fn() },
    downloads: { search: jest.fn() },
  });
  Object.assign(chrome.tabs, { query: jest.fn() });
  renderPopup({ activeTab: "settings", localSourcesNew: true });
  const tile = await screen.findByRole("button", {
    name: /Search More of This Browser.*Off/,
  });
  expect(tile).toHaveTextContent("NEW");
  expect(screen.queryByRole("switch")).toBeNull();
  fireEvent.click(tile);
  const tabs = screen.getByRole("switch", { name: "Open tabs" });
  await waitFor(() => expect(tabs).toBeEnabled());
  fireEvent.click(tabs);
  await waitFor(() => expect(tabs).toBeChecked());
  fireEvent.click(screen.getByRole("button", { name: "Back to settings" }));
  expect(await screen.findByText("Open tabs on")).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: /Search More of This Browser/ })
  );
  const reading = screen.getByRole("switch", { name: "Reading List" });
  await waitFor(() => expect(reading).toBeEnabled());
  fireEvent.click(reading);
  await waitFor(() => expect(reading).toBeChecked());
  fireEvent.click(screen.getByRole("button", { name: "Back to settings" }));
  expect(
    await screen.findByText("Tabs and Reading List on")
  ).toBeInTheDocument();
});

test("manually syncs all history and bookmarks from the header", async () => {
  (readLocalPageCounts as jest.Mock).mockResolvedValue({
    history: 4,
    bookmarks: 2,
  });
  (getSyncPageCounts as jest.Mock)
    .mockResolvedValueOnce({ history: 3, bookmarks: 1 })
    .mockResolvedValueOnce({ history: 3, bookmarks: 1 })
    .mockResolvedValue({ history: 4, bookmarks: 2 });
  (chrome.runtime.sendMessage as jest.Mock).mockResolvedValue({
    success: true,
    history: { success: true, synced: 3 },
    bookmarks: { success: true, synced: 2 },
  });
  renderPopup({ activeTab: "settings" });

  const syncButton = screen.getByRole("button", {
    name: "Sync all history and bookmarks",
  });
  await waitFor(() => expect(syncButton).toBeEnabled());
  fireEvent.click(syncButton);

  expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
    action: "syncAllData",
    host: "https://api.example.com/v1",
  });
  expect(
    await screen.findByText(
      "Sync complete. History and bookmarks are up to date.",
      {},
      { timeout: 3000 }
    )
  ).toBeInTheDocument();
  await waitFor(() => expect(getSyncPageCounts).toHaveBeenCalledTimes(3));
  expect(screen.getAllByText("Up to date")).toHaveLength(2);
  expect(syncButton).toBeDisabled();
});

test("disables manual sync when local and persisted page counts match", async () => {
  (readLocalPageCounts as jest.Mock).mockResolvedValue({
    history: 4,
    bookmarks: 2,
  });
  (getSyncPageCounts as jest.Mock).mockResolvedValue({
    history: 4,
    bookmarks: 2,
  });
  renderPopup({ activeTab: "settings" });

  const syncButton = screen.getByRole("button", {
    name: "Sync all history and bookmarks",
  });
  expect(await screen.findAllByText("Up to date")).toHaveLength(2);
  expect(syncButton).toBeDisabled();
  await waitFor(() =>
    expect(screen.getByLabelText("Sync coverage")).toHaveTextContent(
      "HistoryUp to date4 local · 4 synced · 4 total"
    )
  );
});

test("offers a refresh when local bookmarks exceed the backend cap", async () => {
  (readLocalPageCounts as jest.Mock).mockResolvedValue({
    history: 100,
    bookmarks: 300,
    dirty: { history: false, bookmarks: false },
  });
  (getSyncPageCounts as jest.Mock).mockResolvedValue({
    history: 100,
    bookmarks: 250,
    totals: { history: 100, bookmarks: 250 },
    caps: { history: 100, bookmarks: 250 },
  });
  renderPopup({ activeTab: "settings" });

  const refreshButton = await screen.findByRole("button", {
    name: "Refresh synced history and bookmarks",
  });
  expect(refreshButton).toBeEnabled();
  expect(screen.getByLabelText("Sync coverage")).toHaveTextContent(
    "At capacity — showing your most recent 250"
  );
});

test("uses a one-time full-page introduction for a major update", async () => {
  const { value } = renderPopup({
    updateFlag: false,
    updateNotice: "major",
  });

  expect(
    screen.getByRole("heading", { name: "SurfMind, reimagined." })
  ).toBeInTheDocument();
  expect(screen.queryByPlaceholderText(/Ask SurfMind/)).not.toBeInTheDocument();

  expect(screen.queryByText(/1\.80\.0/)).not.toBeInTheDocument();
  expect(screen.getByText("Pick up where you left off")).toBeInTheDocument();
  expect(screen.getByText("Return to recent searches")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Let's Surf" }));

  await waitFor(() =>
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      "sm-last-seen-version": "1.80.0",
    })
  );
  await waitFor(() =>
    expect(value.setState).toHaveBeenCalledWith({
      updateFlag: true,
      updateNotice: null,
    })
  );
});

test("introduces named cross-browser results for version 1.9.0", async () => {
  const { value } = renderPopup({
    updateFlag: false,
    updateNotice: "major",
    updateVersion: "1.90.0",
  });

  expect(
    screen.getByRole("heading", { name: "Know which browser found it." })
  ).toBeInTheDocument();
  expect(screen.getByText("Name every linked browser")).toBeInTheDocument();
  expect(screen.getByText("Search across linked browsers")).toBeInTheDocument();
  expect(
    screen.getByText("An article you saved for later")
  ).toBeInTheDocument();
  expect(screen.getByText("Found on Work Laptop")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Let's Surf" }));

  await waitFor(() =>
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      "sm-last-seen-version": "1.90.0",
    })
  );
  await waitFor(() =>
    expect(value.setState).toHaveBeenCalledWith({
      updateFlag: true,
      updateNotice: null,
    })
  );
});

test("opens Cross-browser Sync from the version 1.9.0 introduction", async () => {
  const { value } = renderPopup({
    updateFlag: false,
    updateNotice: "major",
    updateVersion: "1.90.0",
  });

  fireEvent.click(screen.getByRole("button", { name: "Set up sync" }));

  await waitFor(() =>
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      "sm-last-seen-version": "1.90.0",
    })
  );
  await waitFor(() =>
    expect(value.setState).toHaveBeenCalledWith(
      expect.objectContaining({ activeTab: "settings" })
    )
  );
});

test("introduces Fast Mode on the version 1.10.0 full page", async () => {
  const { value } = renderPopup({
    updateFlag: false,
    updateNotice: "major",
    updateVersion: "1.100.0",
  });

  expect(
    screen.getByRole("heading", { name: "Choose how SurfMind responds." })
  ).toBeInTheDocument();
  expect(screen.getByText("New: Fast Mode")).toBeInTheDocument();
  expect(
    screen.getByText("Jump straight to matching pages")
  ).toBeInTheDocument();
  expect(
    screen.getByText("Keep Standard when you want an answer")
  ).toBeInTheDocument();
  expect(
    screen.getByText("Choose how closely results should match")
  ).toBeInTheDocument();
  expect(screen.getByText("Clear the history you choose")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Let's Surf" }));

  await waitFor(() =>
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      "sm-last-seen-version": "1.100.0",
    })
  );
  await waitFor(() =>
    expect(value.setState).toHaveBeenCalledWith({
      updateFlag: true,
      updateNotice: null,
    })
  );
});

test("shows the bookmark-folder update at the top for version 1.8.4", async () => {
  const { container, value } = renderPopup({
    updateFlag: false,
    updateNotice: "minor",
    updateVersion: "1.80.4",
  });

  const banner = screen.getByLabelText("What’s new");
  const nav = container.querySelector(".panel-nav");
  expect(banner).toHaveTextContent("Search inside bookmark folders");
  expect(banner).toHaveTextContent(
    "Choose any bookmark folder to search only that folder and its subfolders."
  );
  expect(
    nav!.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Dismiss update" }));

  await waitFor(() =>
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      "sm-last-seen-version": "1.80.4",
    })
  );
  await waitFor(() =>
    expect(value.setState).toHaveBeenCalledWith({
      updateFlag: true,
      updateNotice: null,
    })
  );
});

test("keeps the initial search UI centered with mode and recent searches below", () => {
  const { container } = renderPopup();
  const main = container.querySelector("main");
  const input = screen.getByPlaceholderText("Ask SurfMind about your history…");
  const modeButton = screen.getByRole("button", { name: /^History$/ });
  const recent = screen.getByTestId("recent-searches");

  expect(main).toHaveClass("is-search-empty");
  expect(screen.getByText("SM")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "SurfMind" })).toBeInTheDocument();
  expect(screen.getByText("Smarter browsing starts here.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute(
    "href",
    "https://surfmind.docschat.in/privacy"
  );
  expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute(
    "target",
    "_blank"
  );
  expect(screen.getByRole("link", { name: "Contact" })).toHaveAttribute(
    "href",
    "https://surfmind.docschat.in/contact"
  );
  expect(
    screen.getByRole("contentinfo", { name: "SurfMind links" })
  ).toHaveClass("app-footer");
  expect(
    input.compareDocumentPosition(modeButton) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(
    modeButton.compareDocumentPosition(recent) &
      Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(
    screen.getByRole("button", {
      name: "Choose response mode. Standard selected",
    })
  ).toHaveTextContent("Standard");
});

test("persists the Fast mode selection from the search screen", async () => {
  const { value } = renderPopup();

  fireEvent.click(
    screen.getByRole("button", {
      name: "Choose response mode. Standard selected",
    })
  );
  fireEvent.click(screen.getByRole("menuitemradio", { name: /Fast/ }));

  expect(value.setState).toHaveBeenCalledWith({ searchMode: "fast" });
  await waitFor(() =>
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      searchMode: "fast",
    })
  );
});

test("renders Fast results without an answer card", () => {
  renderPopup({
    query: "deployment article",
    parsed: { summary: "This must not be shown", url: null },
    docs: [{ url: "https://example.com", type: "history" }],
    resultMode: "fast",
    resultFastStrictness: "balanced",
    finalReceived: true,
  });

  expect(screen.queryByText("ANSWER")).not.toBeInTheDocument();
  expect(screen.queryByText("This must not be shown")).not.toBeInTheDocument();
  expect(
    screen.getByText(/Showing close matches \(Balanced\)/)
  ).toBeInTheDocument();
  expect(
    screen.getByText(/Not what you wanted\? Try Broad/)
  ).toBeInTheDocument();
});

test("offers Standard and temporary Broad reruns after a Fast no-match", () => {
  const { value } = renderPopup({
    query: "an uncertain query",
    searchMode: "fast",
    resultMode: "fast",
    resultFastStrictness: "balanced",
    fastNoMatch: true,
    finalReceived: true,
  });

  expect(
    screen.getByRole("heading", { name: "No confident match found" })
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Try Standard" }));
  expect(value.searchStream).toHaveBeenCalledWith(
    expect.objectContaining({
      query: "an uncertain query",
      flag: "history",
      mode: "standard",
    })
  );

  fireEvent.click(screen.getByRole("button", { name: "Use Broad" }));
  expect(value.searchStream).toHaveBeenCalledWith(
    expect.objectContaining({
      mode: "fast",
      fastStrictness: "broad",
    })
  );
  expect(chrome.storage.local.set).not.toHaveBeenCalledWith({
    fastStrictness: "broad",
  });
});

test("keeps settings as a top-right gear outside the mode dropdown", () => {
  renderPopup();

  expect(
    screen.getByRole("button", { name: "Open settings" })
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^History$/ }));

  expect(
    screen.queryByRole("button", { name: "Settings" })
  ).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Bookmarks" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Combined" })).toBeInTheDocument();
});

test("opens completed-answer recent searches on a dedicated page and returns", () => {
  const { container } = renderPopup({
    parsed: { summary: "Completed answer", url: null },
    finalReceived: true,
  });
  const main = container.querySelector("main");

  expect(main).toHaveClass("has-search-activity");
  expect(screen.getByText("SurfMind")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Clear" })).toBeInTheDocument();
  expect(screen.queryByTestId("recent-searches")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Recent Searches" }));

  expect(screen.getByTestId("recent-searches")).toBeInTheDocument();
  expect(screen.queryByText("Completed answer")).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Back to answer" })
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Back to answer" }));

  expect(screen.getByText("Completed answer")).toBeInTheDocument();
  expect(screen.queryByTestId("recent-searches")).not.toBeInTheDocument();
});

test("explains when SurfMind has not captured searchable history yet", () => {
  renderPopup({
    parsed: { summary: "No history data found", url: null },
    finalReceived: true,
  });

  expect(
    screen.getByText("SurfMind hasn’t saved any searchable visits yet.")
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      /Your existing Chrome history isn’t imported automatically\./
    )
  ).toHaveClass("answer-context");
  expect(
    screen
      .getByText(
        /Check Sync Coverage in Settings to make sure your data is synced\./
      )
      .closest(".answer-sync-tip")
  ).toBeInTheDocument();
  expect(screen.queryByText("No history data found")).not.toBeInTheDocument();
});

test("opens sync coverage settings from a no-data answer", () => {
  const { value } = renderPopup({
    parsed: { summary: "No relevant data found", url: null },
    activeTab: "bookmark",
    finalReceived: true,
  });

  expect(
    screen.getByText(
      /Check Sync Coverage in Settings to make sure your data is synced\./
    )
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open Settings" }));

  expect(value.setState).toHaveBeenCalledWith(
    expect.objectContaining({ activeTab: "settings", query: "" })
  );
});

test("hides recent searches while a new search is active", () => {
  renderPopup({
    loading: true,
    disable: true,
    noti: "Retrieving sources...",
  });

  expect(screen.getByText("Retrieving sources...")).toBeInTheDocument();
  expect(screen.queryByTestId("recent-searches")).not.toBeInTheDocument();
});

test("offers an earned rating prompt only after a matched source click", async () => {
  (chrome.storage.local.get as jest.Mock).mockResolvedValue({
    ratePrompt: {
      successfulSearchCount: 5,
      timesShown: 0,
      lastShownAt: null,
      permanentlyDismissed: false,
    },
  });
  renderPopup({
    docs: [{ metadata: { source: "https://example.com" } }],
    parsed: { summary: "A useful answer", url: null },
    finalReceived: true,
  });

  expect(screen.queryByText("Enjoying SurfMind?")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Source card" }));

  expect(await screen.findByText("Enjoying SurfMind?")).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: "Rate on Chrome Web Store" })
  );

  expect(chrome.tabs.create).toHaveBeenCalledWith({
    url: "https://chromewebstore.google.com/detail/surfmind-smarter-browsing/ladckalplikfcplbihpgfnlkonnpehkj/reviews",
  });
  await waitFor(() =>
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      ratePrompt: expect.objectContaining({ permanentlyDismissed: true }),
    })
  );
});

test("shows a back button and keeps the gear on the settings page", async () => {
  renderPopup({
    activeTab: "settings",
    noti: "Browser linked. Shared history is ready to search.",
  });

  expect(
    screen.getByRole("button", { name: "Back to search" })
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Return to search" })
  ).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /Cross-browser Sync/ })
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Privacy/ })).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /Saved History/ })
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /Saved Bookmarks/ })
  ).toBeInTheDocument();
  expect(await screen.findByText("2 browsers linked")).toBeInTheDocument();
  expect(screen.queryByText("Settings view")).not.toBeInTheDocument();
  expect(screen.queryByText("Privacy view")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Search progress")).not.toBeInTheDocument();
  expect(
    screen.queryByText("Browser linked. Shared history is ready to search.")
  ).not.toBeInTheDocument();
});

test("drills into one settings section at a time and returns to the menu", () => {
  renderPopup({ activeTab: "settings" });

  fireEvent.click(screen.getByRole("button", { name: /Cross-browser Sync/ }));
  expect(screen.getByText("Settings view")).toBeInTheDocument();
  expect(screen.queryByText("Privacy view")).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Back to settings" })
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Back to settings" }));
  fireEvent.click(screen.getByRole("button", { name: /Privacy/ }));
  expect(screen.getByText("Privacy view")).toBeInTheDocument();
  expect(screen.queryByText("Settings view")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Back to settings" }));
  fireEvent.click(screen.getByRole("button", { name: /Saved History/ }));
  expect(screen.getByText("Saved history view")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Back to settings" }));
  fireEvent.click(screen.getByRole("button", { name: /Saved Bookmarks/ }));
  expect(screen.getByText("Saved bookmarks view")).toBeInTheDocument();
});

test("opens Fast mode settings and stores strictness for the next search", async () => {
  const { value } = renderPopup({ activeTab: "settings" });

  fireEvent.click(screen.getByRole("button", { name: /Fast Mode/ }));
  expect(
    screen.getByRole("heading", { name: "Fast Mode" })
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("radio", { name: /Precise/i }));
  expect(value.setState).toHaveBeenCalledWith({ fastStrictness: "precise" });
  await waitFor(() =>
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      fastStrictness: "precise",
    })
  );
});

test("opens bookmark search with a folder selected from Settings", () => {
  const { value } = renderPopup({ activeTab: "settings" });

  fireEvent.click(screen.getByRole("button", { name: /Saved Bookmarks/ }));
  fireEvent.click(screen.getByRole("button", { name: "Search saved folder" }));

  expect(value.setState).toHaveBeenCalledWith(
    expect.objectContaining({
      activeTab: "bookmark",
      selectedBookmarkFolder: "Bookmarks bar / Work",
      query: "",
    })
  );
});
