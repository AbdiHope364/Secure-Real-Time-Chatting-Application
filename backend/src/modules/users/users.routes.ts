import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { prisma } from "../../config/db.js";
import { requireAuth } from "../../middleware/auth.js";

const searchUsersSchema = z.object({
  q: z.string().trim().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const updateMeSchema = z.object({
  displayName: z.string().trim().min(1).max(64),
});

const publicProfileSelect = {
  id: true,
  username: true,
  displayName: true,
  createdAt: true,
} as const;

export const usersRouter = Router();
usersRouter.use(requireAuth);

usersRouter.get("/", async (req: Request, res: Response) => {
  const parsed = searchUsersSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid query parameters", details: parsed.error.flatten() });
    return;
  }

  const { q, limit } = parsed.data;
  const users = await prisma.user.findMany({
    where: {
      id: { not: req.user!.sub },
      isActive: true,
      deletedAt: null,
      ...(q
        ? {
            OR: [
              { username: { contains: q, mode: "insensitive" } },
              { displayName: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    select: publicProfileSelect,
    orderBy: { username: "asc" },
    take: limit,
  });

  res.status(200).json({ users });
});

usersRouter.patch("/me", async (req: Request, res: Response) => {
  const parsed = updateMeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }

  const user = await prisma.user.update({
    where: { id: req.user!.sub },
    data: { displayName: parsed.data.displayName },
    select: {
      id: true,
      email: true,
      username: true,
      displayName: true,
      role: true,
      createdAt: true,
    },
  });

  res.status(200).json({ user });
});

usersRouter.get("/:id", async (req: Request, res: Response) => {
  const userId = String(req.params.id);
  const user = await prisma.user.findFirst({
    where: { id: userId, isActive: true, deletedAt: null },
    select: publicProfileSelect,
  });

  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  res.status(200).json({ user });
});
