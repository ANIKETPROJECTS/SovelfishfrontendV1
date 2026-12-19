import test from "node:test";
import assert from "node:assert/strict";
import {
  ADD_ON_API_ORIGINS,
  AddOnApiError,
  getAddOnApiOrigin,
  getAddOnProducts,
  validateAddOnSelections,
} from "./addOnProducts";

test("add-on API origins use the supplied development and production services", () => {
  assert.equal(
    ADD_ON_API_ORIGINS.development,
    "https://b127f11e-98e8-47f6-92f4-b10694eab256-00-2zmffkryabve2.pike.replit.dev",
  );
  assert.equal(ADD_ON_API_ORIGINS.production, "https://admin.freshstockxchange.com");
  assert.equal(getAddOnApiOrigin("development"), ADD_ON_API_ORIGINS.development);
  assert.equal(getAddOnApiOrigin("production"), ADD_ON_API_ORIGINS.production);
});

test("checkout validation sends IDs and quantities and saves only canonical add-on details", async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl = "";
  let requestBody: any;
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input);
    requestBody = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({
      items: [{
        productId: "fish-1",
        addOns: [{
          addOnProductId: "curry-1",
          name: "Curry Mix",
          price: 45,
          quantity: 2,
          weight: "100 g",
          description: "Fresh curry mix",
          imageUrl: "/curry.png",
        }],
      }, {
        productId: "other-1",
        addOns: [],
      }],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  try {
    const items = await validateAddOnSelections("hub-1", [{
      productId: "fish-1",
      name: "Pomfret",
      quantity: 3,
      price: 1200,
      addOns: [{ addOnProductId: "curry-1", quantity: 2 }],
    }, {
      productId: "other-1",
      name: "Chicken",
      quantity: 1,
      price: 300,
    }]);
    assert.match(requestUrl, /\/api\/public\/sub-hubs\/hub-1\/add-on-products\/validate$/);
    assert.deepEqual(requestBody.items[0], {
      productId: "fish-1",
      name: "Pomfret",
      price: 0,
      quantity: 3,
      addOns: [{ addOnProductId: "curry-1", quantity: 2 }],
    });
    assert.deepEqual(requestBody.items[1], {
      productId: "other-1",
      name: "Chicken",
      price: 0,
      quantity: 1,
      addOns: [],
    });
    assert.deepEqual(items[0].addOns?.[0], {
      addOnProductId: "curry-1",
      name: "Curry Mix",
      price: 45,
      quantity: 2,
      weight: "100 g",
      description: "Fresh curry mix",
      imageUrl: "/curry.png",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("checkout validation fails closed if the API omits a selected add-on", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    items: [{ productId: "fish-1", addOns: [] }],
  }), { status: 200, headers: { "Content-Type": "application/json" } });

  try {
    await assert.rejects(
      validateAddOnSelections("hub-1", [{
        productId: "fish-1",
        name: "Pomfret",
        quantity: 1,
        addOns: [{ addOnProductId: "curry-1", quantity: 1 }],
      }]),
      (error: unknown) =>
        error instanceof AddOnApiError &&
        error.message === "A selected add-on is no longer available.",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("checkout skips the validation API when no add-ons are selected", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("Unexpected API request");
  };
  try {
    const items = [{ productId: "fish-1", name: "Pomfret", quantity: 1 }];
    assert.deepEqual(await validateAddOnSelections("hub-1", items), items);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("development falls back to production when Replit Shield redirects the API request", async () => {
  const originalFetch = globalThis.fetch;
  const originalNodeEnv = process.env.NODE_ENV;
  const requestUrls: string[] = [];
  process.env.NODE_ENV = "development";
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    requestUrls.push(url);
    if (url.startsWith(ADD_ON_API_ORIGINS.development)) {
      return new Response("", {
        status: 307,
        headers: { Location: "https://replit.com/__replshield" },
      });
    }
    if (url.includes("/validate")) {
      const requestBody = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({
        items: [{
          productId: requestBody.items[0].productId,
          addOns: [{
            addOnProductId: "curry-1",
            name: "Curry Mix",
            price: 225,
            quantity: 1,
          }],
        }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({
      addOnProducts: [{ id: "curry-1", name: "Curry Mix", price: 225 }],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  try {
    const products = await getAddOnProducts("hub-1", ["fish-1"]);
    const validatedItems = await validateAddOnSelections("hub-1", [{
      productId: "fish-1",
      name: "Pomfret",
      quantity: 1,
      addOns: [{ addOnProductId: "curry-1", quantity: 1 }],
    }]);

    assert.equal(products[0].id, "curry-1");
    assert.equal(validatedItems[0].addOns?.[0].price, 225);
    assert.equal(requestUrls.length, 4);
    assert.ok(requestUrls[0].startsWith(ADD_ON_API_ORIGINS.development));
    assert.ok(requestUrls[1].startsWith(ADD_ON_API_ORIGINS.production));
    assert.ok(requestUrls[2].startsWith(ADD_ON_API_ORIGINS.development));
    assert.ok(requestUrls[3].startsWith(ADD_ON_API_ORIGINS.production));
  } finally {
    globalThis.fetch = originalFetch;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  }
});
