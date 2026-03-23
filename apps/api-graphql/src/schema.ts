import PrismaPlugin from "@pothos/plugin-prisma";
import type PrismaTypes from "@pothos/plugin-prisma/generated";
import SchemaBuilder from "@pothos/core";
import { prisma } from "@techstore/db";

export const builder = new SchemaBuilder<{
  PrismaTypes: PrismaTypes;
}>({
  plugins: [PrismaPlugin],
  prisma: {
    client: prisma,
  },
});

builder.queryType({
  fields: (t) => ({
    health: t.field({
      type: "String",
      resolve: () => "ok",
    }),
    products: t.prismaField({
      type: ["Product"],
      resolve: async (query, root, args, ctx, info) => {
        return prisma.product.findMany({ ...query });
      },
    }),
    product: t.prismaField({
      type: "Product",
      nullable: true,
      args: {
        id: t.arg.string({ required: true }),
      },
      resolve: async (query, root, args, ctx, info) => {
        return prisma.product.findUnique({
          ...query,
          where: { id: args.id },
        });
      },
    }),
  }),
});

builder.prismaObject("Product", {
  fields: (t) => ({
    id: t.exposeID("id"),
    name: t.exposeString("name"),
    description: t.exposeString("description"),
    price: t.exposeFloat("price"),
    image: t.exposeString("image"),
    stock: t.exposeInt("stock"),
  }),
});

export const schema = builder.toSchema();
