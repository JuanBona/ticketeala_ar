-- CreateEnum
CREATE TYPE "revision_senal" AS ENUM ('confirmada', 'descartada');

-- CreateEnum
CREATE TYPE "resultado_revision" AS ENUM ('aceptado', 'rechazado');

-- AlterTable
ALTER TABLE "senal_verificacion" ADD COLUMN     "revision" "revision_senal";

-- AlterTable
ALTER TABLE "verificacion_comprobante" ADD COLUMN     "fecha_revision" TIMESTAMPTZ,
ADD COLUMN     "legajo_revisor" INTEGER,
ADD COLUMN     "motivo_rechazo" VARCHAR(500),
ADD COLUMN     "resultado_revision" "resultado_revision";

-- AddForeignKey
ALTER TABLE "verificacion_comprobante" ADD CONSTRAINT "verificacion_comprobante_legajo_revisor_fkey" FOREIGN KEY ("legajo_revisor") REFERENCES "empleado"("legajo") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- RN16: a rejected receipt always carries the reason the employee will read (D44).
ALTER TABLE "verificacion_comprobante" ADD CONSTRAINT "ck_verificacion_motivo_rechazo"
  CHECK ("resultado_revision" IS DISTINCT FROM 'rechazado' OR "motivo_rechazo" IS NOT NULL);
