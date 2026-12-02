-- AlterTable
ALTER TABLE "rendicion" ADD COLUMN     "fecha_aprobacion" TIMESTAMPTZ,
ADD COLUMN     "legajo_aprobador" INTEGER;

-- AddForeignKey
ALTER TABLE "rendicion" ADD CONSTRAINT "rendicion_legajo_aprobador_fkey" FOREIGN KEY ("legajo_aprobador") REFERENCES "empleado"("legajo") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- D45: an approved report always says who approved it and when.
ALTER TABLE "rendicion" ADD CONSTRAINT "ck_rendicion_aprobacion"
  CHECK ("estado" <> 'aprobada' OR ("legajo_aprobador" IS NOT NULL AND "fecha_aprobacion" IS NOT NULL));
