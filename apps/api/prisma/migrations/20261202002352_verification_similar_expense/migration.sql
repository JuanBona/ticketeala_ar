-- AlterTable
ALTER TABLE "verificacion_comprobante" ADD COLUMN     "id_gasto_similar" INTEGER;

-- AddForeignKey
ALTER TABLE "verificacion_comprobante" ADD CONSTRAINT "verificacion_comprobante_id_gasto_similar_fkey" FOREIGN KEY ("id_gasto_similar") REFERENCES "gasto"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
