import bcrypt from "bcryptjs";
import { Router } from "express";
import jwt, { type SignOptions } from "jsonwebtoken";
import { z } from "zod";
import { prisma } from "../config/databases";
import { env } from "../config/env";
import {
  authenticate,
  buildAuthenticatedUser,
  invalidateUserCache,
  setCachedUser
} from "../middleware/auth.middleware";
import { validateBody } from "../middleware/validate.middleware";
import { logUserActivity } from "../services/audit.service";
import { AppError, asyncHandler } from "../utils/errors";
import { mapRoleCodeToActor } from "../utils/rbac";

const router = Router();

const loginSchema = z.object({
  identifier: z.string().min(2, "Username or email is required").trim(),
  password: z.string().min(4, "Password is required")
});

router.post(
  "/login",
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const { identifier, password } = req.body as z.infer<typeof loginSchema>;
    const normalized = identifier.toLowerCase();

    const account = await prisma.userAccount.findFirst({
      relationLoadStrategy: "join",
      where: {
        OR: [
          { username: { equals: normalized, mode: "insensitive" } },
          { email: { equals: normalized, mode: "insensitive" } }
        ]
      },
      include: {
        role: true,
        employee: {
          include: {
            department: true,
            hospital: { include: { configuration: true } }
          }
        }
      }
    });

    if (!account || !account.password_hash) {
      await logUserActivity({
        actorRole: "System",
        action: "LOGIN_FAILED",
        module: "auth",
        requestId: req.requestId,
        metadata: { identifier: normalized, ip: req.ip }
      });
      throw new AppError("Invalid username/email or password", 401);
    }

    const validPassword = await bcrypt.compare(password, account.password_hash);
    if (!validPassword) {
      await logUserActivity({
        userId: account.id,
        userName: `${account.employee.first_name} ${account.employee.last_name}`.trim(),
        actorRole: mapRoleCodeToActor(account.role.code),
        action: "LOGIN_FAILED",
        module: "auth",
        requestId: req.requestId,
        metadata: { ip: req.ip }
      });
      throw new AppError("Invalid username/email or password", 401);
    }

    if (!account.is_active || account.employee.status !== "Active") {
      throw new AppError("Account is disabled or employee is inactive", 403);
    }

    if (account.employee.hospital && !account.employee.hospital.is_active) {
      throw new AppError("Hospital organization is currently inactive", 403);
    }

    const user = buildAuthenticatedUser(account);
    setCachedUser(user);

    const token = jwt.sign(
      { sub: user.userId, role: user.roleCode, hospitalId: user.hospitalId },
      env.JWT_SECRET,
      { expiresIn: env.JWT_EXPIRES_IN } as SignOptions
    );

    await Promise.all([
      prisma.userAccount.update({
        where: { id: account.id },
        data: { last_login_at: new Date() }
      }),
      logUserActivity({
        hospitalId: user.hospitalId,
        userId: user.userId,
        userName: user.fullName,
        actorRole: user.actorRole,
        action: "LOGIN_SUCCESS",
        module: "auth",
        requestId: req.requestId,
        metadata: { ip: req.ip, hospitalCode: user.hospitalCode }
      })
    ]);

    res.json({ token, user });
  })
);

router.post(
  "/logout",
  authenticate,
  asyncHandler(async (req, res) => {
    const user = req.user!;
    invalidateUserCache(user.userId);
    await logUserActivity({
      userId: user.userId,
      userName: user.fullName,
      actorRole: user.actorRole,
      action: "LOGOUT",
      module: "auth",
      requestId: req.requestId,
      metadata: { ip: req.ip }
    });
    res.json({ ok: true });
  })
);

router.get(
  "/me",
  authenticate,
  asyncHandler(async (req, res) => {
    const account = await prisma.userAccount.findUnique({
      where: { id: req.user!.userId },
      include: { employee: true }
    });
    res.json({
      user: req.user,
      phone: account?.employee.phone ?? null,
      lastLoginAt: account?.last_login_at ?? null
    });
  })
);

export default router;
