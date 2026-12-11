import { readFile } from "node:fs/promises";
import type { Store } from "./storage.js";
import type { Capture, TimelineEvent, State } from "@tracepin/capture-core";
const samples: [string, string, State, number, string][] = [
  [
    "Add to cart button not working",
    "/products/luna-sofa",
    "open",
    8,
    "TypeError",
  ],
  [
    "Checkout stuck on loading",
    "/checkout",
    "in_progress",
    26,
    "Stalled loading",
  ],
  ["Product images not loading", "/collections/living", "open", 55, "HTTP 404"],
  ["Discount code applies twice", "/cart", "open", 130, "GraphQL"],
  [
    "Mobile menu overlaps content",
    "/collections",
    "in_progress",
    240,
    "Visual",
  ],
  ["Search returns empty results", "/search", "resolved", 420, "HTTP 503"],
  [
    "Unable to save shipping address",
    "/account/addresses",
    "open",
    720,
    "TypeError",
  ],
  ["Cart total not updating", "/cart", "resolved", 1440, "GraphQL"],
  ["Footer links are misaligned", "/about", "resolved", 2880, "Visual"],
];
export async function seed(store: Store) {
  const sample: Capture = JSON.parse(
    await readFile(new URL("../seeds/replay.json", import.meta.url), "utf8"),
  );
  for (const [
    i,
    [title, route, state, minutes, errorType],
  ] of samples.entries()) {
    const now = Date.now() - minutes * 60000,
      start = now - 24000;
    const url = "https://forma.store" + route;
    const events: TimelineEvent[] = i
      ? [
          {
            at: start,
            kind: "console",
            level: "info",
            message: "Navigated to " + route,
          },
          { at: now, kind: "error", message: title, errorType },
        ]
      : [
          {
            at: start + 480,
            kind: "network",
            message: "GET /api/products/luna-sofa",
            status: 200,
            method: "GET",
            duration: 124,
            url: "https://forma.store/api/products/luna-sofa",
          },
          {
            at: start + 1450,
            kind: "console",
            level: "info",
            message: "Product details loaded",
          },
          {
            at: start + 3750,
            kind: "network",
            message: "GET /api/inventory",
            status: 200,
            method: "GET",
            duration: 67,
            url: "https://forma.store/api/inventory",
          },
          {
            at: start + 5230,
            kind: "console",
            level: "warn",
            message: "Cart session expired, refreshing session",
          },
          ...sample.events.map((e) => ({
            ...e,
            at: start + e.at - 1767225601000,
          })),
          {
            at: start + 7190,
            kind: "network",
            message: "POST /api/cart/items",
            method: "POST",
            url: "https://forma.store/api/cart/items",
            status: 500,
            level: "error",
            duration: 90,
          },
          {
            at: start + 7210,
            kind: "error",
            message:
              "TypeError: Cannot read properties of undefined (reading 'id')",
            stack:
              "TypeError: [REDACTED]\n    at addToCart (src/components/ProductForm.tsx:84:12)\n    at onClick (src/components/AddToCart.tsx:37:5)",
            errorType,
          },
          {
            at: start + 7690,
            kind: "console",
            level: "error",
            message: "Failed to add item to cart",
          },
          {
            at: start + 10800,
            kind: "console",
            level: "warn",
            message: "Retrying cart request",
          },
          {
            at: start + 14020,
            kind: "network",
            message: "POST /api/cart/items",
            status: 500,
            level: "error",
            duration: 60,
            method: "POST",
            url: "https://forma.store/api/cart/items",
          },
          {
            at: start + 14120,
            kind: "error",
            message: "Cart update failed after retry",
            errorType: "Error",
          },
        ];
    const context = i
      ? {
          ...sample.context,
          selector: "main",
          styles: {},
          x: 0,
          y: 0,
          parentHTML: "<body><main>…</main></body>",
        }
      : { ...sample.context, component: "React · AddToCart" };
    const { id } = await store.ingest(
      {
        project: "demo",
        title,
        url,
        context,
        mode: "demo",
        description: i
          ? title
          : "Clicking Add to cart on the Luna Sofa page leaves the bag empty. The button briefly dims, then returns to its original state.",
        events: events.sort((a, b) => a.at - b.at),
        replay: i
          ? []
          : sample.replay.map((e) => ({
              ...e,
              timestamp: e.timestamp + start,
            })),
      },
      now,
    );
    await store.sql("UPDATE reports SET id=$1,state=$2 WHERE id=$3", [
      "TP-" + (128 - i),
      state,
      id,
    ]);
  }
}
