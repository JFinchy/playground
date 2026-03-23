import { initTRPC } from "@trpc/server";
import { Context } from "./context";
import { z } from "zod";

const t = initTRPC.context<Context>().create();

export const router = t.router;
export const publicProcedure = t.procedure;

export const appRouter = router({
  health: publicProcedure.query(() => {
    return { status: "ok", service: "api-trpc" };
  }),
  getProducts: publicProcedure.query(async ({ ctx }) => {
    return ctx.prisma.product.findMany();
  }),
  getProduct: publicProcedure.input(z.string()).query(async ({ ctx, input }) => {
    return ctx.prisma.product.findUnique({
      where: { id: input },
    });
  }),
});

export type AppRouter = typeof appRouter;
