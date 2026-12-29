import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import Popup from "../components/Popup";
import UserState from "../context/UserState";

jest.mock("../components/RecentSearches", () => () => (
  <div data-testid="recent-searches">Recent searches</div>
));

function createSseResponse(events: Array<{ step: string; data: unknown }>) {
  const payload = events
    .map((event) => `data: ${JSON.stringify(event)}\n\n`)
    .join("");
  const bytes = Buffer.from(payload, "utf8");
  let readDone = false;

  return {
    ok: true,
    status: 200,
    body: {
      getReader: () => ({
        read: jest.fn(async () => {
          if (readDone) {
            return { value: undefined, done: true };
          }
          readDone = true;
          return { value: bytes, done: false };
        }),
      }),
    },
  };
}

function createPendingSseResponse() {
  return {
    ok: true,
    status: 200,
    body: {
      getReader: () => ({
        read: jest.fn(() => new Promise(() => {})),
      }),
    },
  };
}

function mockSearchStreamQueue(responses: unknown[]) {
  const queue = [...responses];
  (global.fetch as jest.Mock).mockImplementation(async (input: RequestInfo) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.includes("/search-stream")) {
      return queue.shift();
    }
    if (url.endsWith("/saved/list")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ items: [], count: 0, limit: 20 }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ history: 0, bookmarks: 0 }),
    };
  });
}

const originalTextDecoder = global.TextDecoder;

beforeAll(() => {
  if (typeof global.TextDecoder === "undefined") {
    global.TextDecoder = class {
      decode(value?: Uint8Array) {
        return value ? Buffer.from(value).toString("utf8") : "";
      }
    } as unknown as typeof TextDecoder;
  }
});

afterAll(() => {
  global.TextDecoder = originalTextDecoder;
});

beforeEach(() => {
  global.fetch = jest.fn();
  global.chrome = {
    runtime: {
      getManifest: jest.fn(() => ({ version: "1.10.1" })),
      sendMessage: jest.fn().mockResolvedValue({ success: true }),
    },
    tabs: {
      create: jest.fn(),
    },
    storage: {
      local: {
        get: jest.fn(async (keys?: unknown) => {
          const defaults =
            keys && typeof keys === "object" && !Array.isArray(keys)
              ? (keys as Record<string, unknown>)
              : {};
          return {
            ...defaults,
            "sm-last-seen-version": "1.10.1",
            userId: "browser-123",
            navigationData: [],
          };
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

afterEach(() => {
  jest.restoreAllMocks();
});

const renderApp = () =>
  render(
    <UserState>
      <Popup prop={{ host: "https://api.example.com/v1" }} />
    </UserState>
  );

async function submitSearch(query: string) {
  const input = await screen.findByPlaceholderText(
    "Ask SurfMind about your history…"
  );
  fireEvent.change(input, { target: { value: query } });
  fireEvent.keyDown(input, { key: "Enter", code: "Enter" });
}

test("displays backend notice verbatim in Standard mode even with no results", async () => {
  mockSearchStreamQueue([
    createSseResponse([
      {
        step: "final",
        data: {
          mode: "standard",
          result: "No relevant data found",
          docs: [],
          notice:
            "Showing matches from your linked laptop while sync finishes.",
        },
      },
    ]),
  ]);

  renderApp();
  await submitSearch("kubernetes notes");

  const notice = await screen.findByRole("status");
  expect(notice).toHaveTextContent(
    "Showing matches from your linked laptop while sync finishes."
  );
  expect(screen.queryByText(/Found in /)).not.toBeInTheDocument();
});

test("shows frontend elapsed time in Standard and Fast modes", async () => {
  mockSearchStreamQueue([
    createSseResponse([
      {
        step: "final",
        data: {
          mode: "standard",
          result: "Summary from Standard search",
          docs: [{ metadata: { source: "https://example.com/a" } }],
          duration_ms: 9700,
        },
      },
    ]),
    createSseResponse([
      {
        step: "final",
        data: {
          mode: "fast",
          results: [{ url: "https://example.com/b", title: "Fast Hit" }],
          duration_ms: 9700,
        },
      },
    ]),
  ]);

  renderApp();
  await submitSearch("first query");
  expect(await screen.findByText(/Found in \d+\.\ds/)).toBeInTheDocument();

  fireEvent.click(
    screen.getByRole("button", {
      name: "Choose response mode. Standard selected",
    })
  );
  fireEvent.click(screen.getByRole("menuitemradio", { name: /Fast/ }));

  await submitSearch("second query");
  expect(await screen.findByText(/Fast Hit/)).toBeInTheDocument();
  expect(await screen.findByText(/Found in \d+\.\ds/)).toBeInTheDocument();
});

test("shows elapsed time even when backend duration is omitted", async () => {
  mockSearchStreamQueue([
    createSseResponse([
      {
        step: "final",
        data: {
          mode: "standard",
          result: "Answer without timing",
          docs: [{ metadata: { source: "https://example.com/no-timing" } }],
        },
      },
    ]),
  ]);

  renderApp();
  await submitSearch("query without timing");

  expect(await screen.findByText("Answer without timing")).toBeInTheDocument();
  expect(await screen.findByText(/Found in \d+\.\ds/)).toBeInTheDocument();
});

test("clears previous notice and timing as soon as a new search starts", async () => {
  mockSearchStreamQueue([
    createSseResponse([
      {
        step: "final",
        data: {
          mode: "standard",
          result: "Initial answer",
          docs: [{ metadata: { source: "https://example.com/first" } }],
          notice: "First search notice",
          duration_ms: 9700,
        },
      },
    ]),
    createPendingSseResponse(),
  ]);

  renderApp();
  await submitSearch("initial query");

  expect(await screen.findByText("First search notice")).toBeInTheDocument();
  expect(await screen.findByText(/Found in \d+\.\ds/)).toBeInTheDocument();

  await submitSearch("follow-up query");

  await waitFor(() =>
    expect(screen.queryByText("First search notice")).not.toBeInTheDocument()
  );
  expect(screen.queryByText(/Found in /)).not.toBeInTheDocument();
});

const enableLocalSearch = (enabled = true) => {
  const storage: Record<string, unknown> = {
    userId: "browser-123",
    "sm-last-seen-version": "1.10.1",
    navigationData: [],
    ...(enabled
      ? { localSources: { tabs: true, downloads: true, readingList: true } }
      : {}),
  };
  (chrome.storage.local.get as jest.Mock).mockImplementation(async (keys) => ({
    ...keys,
    ...storage,
  }));
  (chrome.storage.local.set as jest.Mock).mockImplementation(async (values) => {
    Object.assign(storage, values);
  });
  Object.assign(chrome, {
    readingList: { query: jest.fn().mockResolvedValue([]) },
    windows: { update: jest.fn() },
    permissions: {
      contains: jest.fn().mockResolvedValue(true),
      request: jest.fn().mockResolvedValue(true),
      onRemoved: { addListener: jest.fn(), removeListener: jest.fn() },
    },
    downloads: {
      search: jest.fn().mockResolvedValue([
        {
          id: 1,
          filename: "/private/guide.pdf",
          referrer: "https://example.com",
          state: "complete",
          danger: "safe",
          fileSize: 2048,
          exists: false,
        },
      ]),
    },
  });
  Object.assign(chrome.tabs, {
    query: jest.fn().mockResolvedValue(
      Array.from({ length: 6 }, (_, id) => ({
        id,
        title: `Guide ${id}`,
        url: `https://local.example/${id}`,
      }))
    ),
  });
  (chrome.runtime.sendMessage as jest.Mock).mockResolvedValue({
    allowed: true,
    success: true,
  });
};

const submitCombined = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "History" }));
  fireEvent.click(screen.getByRole("button", { name: "Combined" }));
  const input = await screen.findByPlaceholderText(
    "Ask across history and bookmarks…"
  );
  fireEvent.change(input, { target: { value: "guide" } });
  fireEvent.keyDown(input, { key: "Enter", code: "Enter" });
};

test("renders server cards before local lookup and switches tabs without opening a duplicate", async () => {
  enableLocalSearch();
  const url = "https://example.com/article";
  const tab = { id: 9, title: "Notes", url: url + "?utm_medium=email" };
  (chrome.tabs.query as jest.Mock).mockResolvedValue([tab]);
  Object.assign(chrome.tabs, {
    update: jest.fn().mockResolvedValue({ windowId: 3 }),
  });
  (chrome.readingList.query as jest.Mock).mockResolvedValue([
    { title: "Notes", url },
  ]);
  let finishDownloads!: (files: unknown[]) => void;
  (chrome.downloads.search as jest.Mock)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([])
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishDownloads = resolve;
        })
    );
  mockSearchStreamQueue([
    createSseResponse([
      {
        step: "final",
        data: {
          result: "Answer",
          docs: [
            {
              metadata: {
                type: "history",
                title: "Article",
                source: url + "#top",
              },
            },
            {
              metadata: {
                type: "bookmark",
                title: "Another",
                source: "https://example.com/other",
              },
            },
          ],
        },
      },
    ]),
  ]);
  renderApp();
  await submitCombined();
  expect(await screen.findByText(/Article/)).toBeInTheDocument();
  expect(screen.queryByText("On this browser")).not.toBeInTheDocument();
  await waitFor(() => expect(finishDownloads).toBeDefined());
  finishDownloads([
    {
      id: 1,
      referrer: url,
      filename: "/private/notes.pdf",
      state: "complete",
      danger: "safe",
    },
  ]);
  const switchTab = await screen.findByRole("button", {
    name: "Open in a tab",
  });
  expect(screen.getByText("In Reading list")).toBeInTheDocument();
  expect(screen.queryByText("Downloaded: notes.pdf")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "+1" }));
  expect(screen.getByText("Downloaded: notes.pdf")).toBeInTheDocument();
  fireEvent.click(switchTab);
  await waitFor(() =>
    expect(chrome.windows.update).toHaveBeenCalledWith(3, { focused: true })
  );
  expect(chrome.tabs.update).toHaveBeenCalledWith(9, { active: true });
  expect(chrome.tabs.create).not.toHaveBeenCalled();
  expect(JSON.stringify((global.fetch as jest.Mock).mock.calls)).not.toContain(
    "notes.pdf"
  );
});

test("Combined shows local results while the stream is pending and saves only an explicitly starred page", async () => {
  enableLocalSearch();
  mockSearchStreamQueue([createPendingSseResponse()]);
  renderApp();
  await submitCombined();
  expect(
    await screen.findByRole("region", { name: "On this browser" })
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Show in folder: guide.pdf" })
  ).toBeDisabled();
  expect(screen.getByText("File no longer on this device")).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Save link" })).toHaveLength(5);
  expect(screen.queryByText("Guide 5")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Show more Tabs" }));
  expect(await screen.findByText("Guide 5")).toBeInTheDocument();
  const calls = (global.fetch as jest.Mock).mock.calls;
  expect(JSON.stringify(calls)).not.toContain("local.example");
  expect(JSON.stringify(calls)).not.toContain("guide.pdf");
  fireEvent.click(screen.getAllByRole("button", { name: "Save link" })[0]);
  await waitFor(() =>
    expect(calls.some(([url]) => url.endsWith("/saved/add"))).toBe(true)
  );
  const [, request] = calls.find(([url]) => url.endsWith("/saved/add"))!;
  expect(JSON.parse(request.body)).toMatchObject({
    url: "https://local.example/0",
    source_type: "unknown",
    saved_from_query: "guide",
  });
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect(screen.queryByText("On this browser")).not.toBeInTheDocument();
});

test.each([
  ["History", "history", "Nothing in your history"],
  ["Bookmarks", "bookmark", "Nothing in your bookmarks"],
  ["Combined", "combined", "Nothing in your history or bookmarks"],
])(
  "Fast %s keeps local matches separate from the server scope",
  async (label, flag, message) => {
    enableLocalSearch();
    mockSearchStreamQueue([
      createSseResponse([
        { step: "final", data: { mode: "fast", results: [] } },
      ]),
    ]);
    renderApp();
    fireEvent.click(
      await screen.findByRole("button", { name: /Standard selected/ })
    );
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Fast/ }));
    if (label !== "History") {
      fireEvent.click(screen.getByRole("button", { name: "History" }));
      fireEvent.click(screen.getByRole("button", { name: label }));
    }
    const input = await screen.findByPlaceholderText(
      /Ask .*history|Ask .*bookmarks/i
    );
    fireEvent.change(input, { target: { value: "guide" } });
    fireEvent.keyDown(input, { key: "Enter", code: "Enter" });
    expect(await screen.findByText("Guide 0")).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: message })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Try Standard" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Use Broad" })
    ).toBeInTheDocument();
    const [, request] = (global.fetch as jest.Mock).mock.calls.find(([url]) =>
      url.endsWith("/search-stream")
    )!;
    expect(JSON.parse(request.body)).toMatchObject({
      flag,
      mode: "fast",
      query: "guide",
    });
    expect(request.body).not.toContain("local.example");
  }
);

test("Standard shows local results and identifies the empty history scope", async () => {
  enableLocalSearch();
  mockSearchStreamQueue([
    createSseResponse([
      { step: "final", data: { result: "No relevant data found" } },
    ]),
  ]);
  renderApp();
  await submitSearch("guide");
  expect(await screen.findByText("Guide 0")).toBeInTheDocument();
  expect(
    await screen.findByText("Nothing in your history")
  ).toBeInTheDocument();
});

test("search never prompts to enable sources when they are off", async () => {
  enableLocalSearch(false);
  mockSearchStreamQueue([
    createSseResponse([{ step: "final", data: { result: "Answer" } }]),
  ]);
  renderApp();
  await submitSearch("guide");
  expect(await screen.findByText("Answer")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Enable" })
  ).not.toBeInTheDocument();
  expect(chrome.permissions.request).not.toHaveBeenCalled();
  expect(chrome.tabs.query).not.toHaveBeenCalled();
});

test("shows an actionable notice when Downloads lookup fails while keeping tab matches and server results", async () => {
  enableLocalSearch();
  (chrome.downloads.search as jest.Mock).mockRejectedValue(
    new Error("Downloads unavailable")
  );
  mockSearchStreamQueue([
    createSseResponse([{ step: "final", data: { result: "Server answer" } }]),
  ]);
  renderApp();
  await submitCombined();
  expect(await screen.findByText("Server answer")).toBeInTheDocument();
  expect(await screen.findByText("Guide 0")).toBeInTheDocument();
  expect(
    await screen.findByText(
      "Could not search Downloads. Check browser permissions or try again."
    )
  ).toBeInTheDocument();
});

test("empty local search shows no failure notice and cancellation stays silent", async () => {
  enableLocalSearch();
  (chrome.tabs.query as jest.Mock).mockResolvedValue([]);
  (chrome.downloads.search as jest.Mock).mockResolvedValue([]);
  (chrome.readingList.query as jest.Mock).mockResolvedValue([]);
  mockSearchStreamQueue([
    createSseResponse([{ step: "final", data: { result: "Server answer" } }]),
  ]);
  renderApp();
  await submitCombined();
  expect(await screen.findByText("Server answer")).toBeInTheDocument();
  expect(screen.queryByText(/Could not search/)).not.toBeInTheDocument();
  expect(screen.queryByText("On this browser")).not.toBeInTheDocument();

  let rejectDownloads!: (error: Error) => void;
  (chrome.downloads.search as jest.Mock).mockImplementationOnce(
    () =>
      new Promise((_, reject) => {
        rejectDownloads = reject;
      })
  );
  mockSearchStreamQueue([createPendingSseResponse()]);
  const input = await screen.findByPlaceholderText(
    "Ask across history and bookmarks…"
  );
  fireEvent.change(input, { target: { value: "guide" } });
  fireEvent.keyDown(input, { key: "Enter", code: "Enter" });
  await waitFor(() => expect(rejectDownloads).toBeDefined());
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  rejectDownloads(new Error("aborted"));
  await Promise.resolve();
  expect(screen.queryByText(/Could not search/)).not.toBeInTheDocument();
});
