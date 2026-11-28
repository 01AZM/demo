-- CreateTable
CREATE TABLE "StorefrontProductOrder" (
    "id" TEXT NOT NULL,
    "surface" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StorefrontProductOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex (mirror @@unique([surface, productId]))
CREATE UNIQUE INDEX "StorefrontProductOrder_surface_productId_key" ON "StorefrontProductOrder"("surface", "productId");

-- CreateIndex (mirror @@unique([surface, position]))
CREATE UNIQUE INDEX "StorefrontProductOrder_surface_position_key" ON "StorefrontProductOrder"("surface", "position");

-- AddForeignKey (mirror product @relation with onDelete: Cascade)
ALTER TABLE "StorefrontProductOrder" ADD CONSTRAINT "StorefrontProductOrder_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
