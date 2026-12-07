import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import {
  agentChatSchema,
  agentMemoryUpsertSchema,
  agentSettingsSchema,
  deleteConversation,
  getAgentActivity,
  getAgentHealth,
  getAgentSettings,
  getAgentTools,
  getAgentUsage,
  getConversation,
  getTask,
  handleAgentChat,
  handleCancelTask,
  handleDeleteMemory,
  handleListMemory,
  handleRetryTask,
  handleUpsertMemory,
  listConversations,
  listTasks,
  updateAgentSettings,
} from "./agent.controller";

export const agentRouter = Router();

agentRouter.use(requireAuth);

const idParam = z.object({ id: z.string().min(1) });

agentRouter.post("/chat", validate({ body: agentChatSchema }), handleAgentChat);

agentRouter.get("/conversations", listConversations);
agentRouter.get(
  "/conversations/:id",
  validate({ params: idParam }),
  getConversation
);
agentRouter.delete(
  "/conversations/:id",
  validate({ params: idParam }),
  deleteConversation
);

agentRouter.get("/tasks", listTasks);
agentRouter.get("/tasks/:id", validate({ params: idParam }), getTask);
agentRouter.post(
  "/tasks/:id/cancel",
  validate({ params: idParam }),
  handleCancelTask
);
agentRouter.post(
  "/tasks/:id/retry",
  validate({ params: idParam }),
  handleRetryTask
);

agentRouter.get("/activity", getAgentActivity);
agentRouter.get("/tools", getAgentTools);

agentRouter.get("/memory", handleListMemory);
agentRouter.put(
  "/memory",
  validate({ body: agentMemoryUpsertSchema }),
  handleUpsertMemory
);
agentRouter.delete(
  "/memory/:id",
  validate({ params: idParam }),
  handleDeleteMemory
);

agentRouter.get("/health", getAgentHealth);
agentRouter.get("/usage", getAgentUsage);
agentRouter.get("/settings", getAgentSettings);
agentRouter.put(
  "/settings",
  validate({ body: agentSettingsSchema }),
  updateAgentSettings
);
