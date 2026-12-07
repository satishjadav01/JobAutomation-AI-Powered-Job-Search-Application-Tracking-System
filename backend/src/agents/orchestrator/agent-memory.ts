import { NotFoundError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";

const SENSITIVE_KEY_PATTERN = /password|token|secret|api[_-]?key|oauth|credential/i;

export async function listAgentMemory(userId: string) {
  return prisma.agentMemory.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
  });
}

export async function upsertAgentMemory(
  userId: string,
  params: { key: string; value: string; category?: string }
) {
  if (SENSITIVE_KEY_PATTERN.test(params.key)) {
    throw new Error("Sensitive credentials cannot be stored in agent memory.");
  }

  return prisma.agentMemory.upsert({
    where: { userId_key: { userId, key: params.key.trim() } },
    update: {
      value: params.value.trim(),
      category: params.category ?? "PREFERENCE",
    },
    create: {
      userId,
      key: params.key.trim(),
      value: params.value.trim(),
      category: params.category ?? "PREFERENCE",
    },
  });
}

export async function deleteAgentMemory(userId: string, memoryId: string) {
  const existing = await prisma.agentMemory.findFirst({
    where: { id: memoryId, userId },
  });
  if (!existing) {
    throw new NotFoundError("Agent memory item not found");
  }
  await prisma.agentMemory.delete({ where: { id: memoryId } });
  return { deletedId: memoryId };
}
