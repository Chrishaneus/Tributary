import {
  describe,
  expect,
  it,
} from "vitest";
import {
  listedChats,
  messageTriggerProblem,
  newMessageTrigger,
} from "#lib/common/messaging/message-trigger.ts";
import { parseWorkflow } from "#lib/server/workflow-schema.ts";
import { makeWorkflow, node } from "#lib/testing/workflow-builders.ts";

const trigger = { ...newMessageTrigger(), enabled: true };

describe("message trigger settings", () => {
  it("read the chats however they're separated", () => {
    expect(listedChats("42, -1001\n7;8")).toEqual(["42", "-1001", "7", "8"]);
  });

  it("need the chats' ids, and a secret's name", () => {
    expect(messageTriggerProblem(trigger)).toBeUndefined();
    expect(
      messageTriggerProblem({
        ...trigger,
        chats: "@ada",
      }),
    ).toMatch(/"@ada" isn't a chat's id/);
    expect(
      messageTriggerProblem({
        ...trigger,
        chats: "@ada",
        from: "anyone",
      }),
    ).toBeUndefined();
    expect(
      messageTriggerProblem({
        ...trigger,
        tokenSecret: "123:abc",
      }),
    ).toMatch(/name of the secret/);
  });

  it("need what each service does", () => {
    const whatsapp = { ...newMessageTrigger("whatsapp"), phoneNumberId: "106540352242922" };

    expect(messageTriggerProblem(newMessageTrigger("whatsapp"))).toMatch(/phone number id/);
    expect(
      messageTriggerProblem({
        ...whatsapp,
        chats: "447700900123, US.13491208655302741918",
      }),
    ).toBeUndefined();
    expect(
      messageTriggerProblem({
        ...whatsapp,
        chats: "+447700900123",
      }),
    ).toMatch(/only digits/);
    expect(
      messageTriggerProblem({
        ...whatsapp,
        appSecret: "",
      }),
    ).toMatch(/Meta app's secret/);
    expect(messageTriggerProblem(newMessageTrigger("messenger"))).toMatch(/account and the Page/);
    expect(
      messageTriggerProblem({
        ...newMessageTrigger("messenger"),
        account: "meta:1",
        page: "2",
      }),
    ).toBeUndefined();
    expect(
      messageTriggerProblem({
        ...newMessageTrigger("viber"),
        chats: "01234567890A=",
      }),
    ).toBeUndefined();
    expect(
      messageTriggerProblem({
        ...newMessageTrigger("viber"),
        chats: "@ada",
      }),
    ).toMatch(/looks like/);
  });

  it("are checked when a workflow is saved, once they're on", () => {
    const save = (messages: unknown) =>
      parseWorkflow({
        ...makeWorkflow([node("t", "trigger")], []),
        messages,
      });

    expect(save({ enabled: false }).messages).toEqual(newMessageTrigger());
    expect(() =>
      save({
        enabled: true,
        chats: "ada",
      }),
    ).toThrow('Messages: "ada"');
    expect(() =>
      save({
        enabled: true,
        from: "friends",
      }),
    ).toThrow("messages.from");
    expect(() =>
      save({
        enabled: true,
        service: "pigeon",
      }),
    ).toThrow("messages.service");
    expect(() => save({ enabled: "yes" })).toThrow("messages.enabled");
  });
});
