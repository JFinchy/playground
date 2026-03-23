import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding database...");

  const products = Array.from({ length: 50 }).map((_, i) => ({
    name: `Tech Gadget ${i + 1}`,
    description: `This is a high-quality tech gadget number ${i + 1}. perfect for your needs.`,
    price: Math.floor(Math.random() * 1000) + 10,
    image: `https://picsum.photos/seed/${i + 1}/200/200`,
    stock: Math.floor(Math.random() * 100),
  }));

  for (const product of products) {
    await prisma.product.create({
      data: product,
    });
  }

  console.log("Seeding complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
