import assert from "node:assert/strict";
import test from "node:test";
import { sendMetaWhatsAppOtp, sendMetaWhatsAppTemplate } from "./metaWhatsApp";

test("sends the OTP using the approved copy-code authentication template", async () => {
  let requestUrl = "";
  let requestInit: RequestInit | undefined;

  const result = await sendMetaWhatsAppOtp({
    accessToken: "test-access-token",
    phoneNumberId: "123456789",
    recipientPhone: "919876543210",
    otp: "123456",
    templateName: "otp_website",
    languageCode: "en_US",
    fetcher: async (input, init) => {
      requestUrl = String(input);
      requestInit = init;
      return new Response(JSON.stringify({ messages: [{ id: "wamid.test" }] }), { status: 200 });
    },
  });

  assert.equal(requestUrl, "https://graph.facebook.com/v26.0/123456789/messages");
  assert.equal(requestInit?.method, "POST");
  assert.equal(new Headers(requestInit?.headers).get("authorization"), "Bearer test-access-token");
  assert.equal(new Headers(requestInit?.headers).get("content-type"), "application/json");
  assert.deepEqual(JSON.parse(String(requestInit?.body)), {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: "919876543210",
    type: "template",
    template: {
      name: "otp_website",
      language: { code: "en_US" },
      components: [
        { type: "body", parameters: [{ type: "text", text: "123456" }] },
        {
          type: "button",
          sub_type: "url",
          index: "0",
          parameters: [{ type: "text", text: "123456" }],
        },
      ],
    },
  });
  assert.deepEqual(result, { ok: true, messageId: "wamid.test" });
});

test("returns a provider failure status without exposing its response body", async () => {
  const result = await sendMetaWhatsAppOtp({
    accessToken: "test-access-token",
    phoneNumberId: "123456789",
    recipientPhone: "919876543210",
    otp: "123456",
    templateName: "otp_website",
    languageCode: "en_US",
    fetcher: async () => new Response(JSON.stringify({
      error: { message: "sensitive provider error body", code: 100, error_subcode: 33 },
    }), { status: 400 }),
  });

  assert.deepEqual(result, { ok: false, status: 400, errorCode: 100, errorSubcode: 33 });
});

test("sends an order dispatch template with its approved body parameters", async () => {
  let requestInit: RequestInit | undefined;

  const result = await sendMetaWhatsAppTemplate({
    accessToken: "test-access-token",
    phoneNumberId: "123456789",
    recipientPhone: "919876543210",
    templateName: "order_out_for_delivery",
    languageCode: "en_US",
    bodyParameters: ["Sairaj", "FTW202612310", "1.00"],
    fetcher: async (_input, init) => {
      requestInit = init;
      return new Response(JSON.stringify({ messages: [{ id: "wamid.dispatch" }] }), { status: 200 });
    },
  });

  assert.deepEqual(JSON.parse(String(requestInit?.body)), {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: "919876543210",
    type: "template",
    template: {
      name: "order_out_for_delivery",
      language: { code: "en_US" },
      components: [{
        type: "body",
        parameters: [
          { type: "text", text: "Sairaj" },
          { type: "text", text: "FTW202612310" },
          { type: "text", text: "1.00" },
        ],
      }],
    },
  });
  assert.deepEqual(result, { ok: true, messageId: "wamid.dispatch" });
});
