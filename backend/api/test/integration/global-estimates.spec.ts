import { randomUUID } from "crypto";
import { Database } from "../../src/database/database.service";
import { PriceEstimateService } from "../../src/suggest/price-estimate.service";
import * as engine from "../../src/suggest/aiEngine";

describe("persistent global estimate identity", () => {
  const db = new Database();
  let first: string, second: string;
  const key = process.env.GEMINI_API_KEY;
  beforeAll(async () => {
    if (!process.env.DATABASE_URL?.includes("sprint6_generated_catalog_test"))
      throw new Error("Dedicated disposable database required");
    await db.$connect();
    const id = randomUUID().replace(/-/g, "");
    [first, second] = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('labassist.price_pipeline','on',true)`;
      const [category] = await tx.$queryRaw<
        { n: number }[]
      >`SELECT COALESCE(max(sort_order),0)+1 n FROM labassist_student.catalog_categories`;
      await tx.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) VALUES(${id},'Fixture','Fixture',${category.n})`;
      await tx.$executeRaw`INSERT INTO labassist_student.catalog_models(id,version,name,definition) VALUES(${id},1,'Fixture','{}'::jsonb)`;
      await tx.$executeRaw`INSERT INTO labassist_student.catalog_parts(key,model_id,model_version,category_id,name_en,name_ar) VALUES(${id},${id},1,${id},'Fixture','Fixture')`;
      const a = (
        await tx.$queryRaw<
          { id: string }[]
        >`INSERT INTO labassist_student.catalog_part_variants(part_key,manufacturer,model_number,package_or_revision,created_by) VALUES(${id},'Fixture','A','1',NULL) RETURNING id`
      )[0].id;
      const b = (
        await tx.$queryRaw<
          { id: string }[]
        >`INSERT INTO labassist_student.catalog_part_variants(part_key,manufacturer,model_number,package_or_revision,created_by) VALUES(${id},'Fixture','B','1',NULL) RETURNING id`
      )[0].id;
      return [a, b];
    });
  });
  afterAll(async () => {
    if (key === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = key;
    jest.restoreAllMocks();
    await db.$disconnect();
  });
  it("shares a stored exact-variant estimate between service instances and keeps variants distinct", async () => {
    process.env.GEMINI_API_KEY = "test-only";
    jest.spyOn(engine, "createAiClient").mockReturnValue({} as any);
    const generate = jest
      .spyOn(engine, "generateStructured")
      .mockImplementation(
        async (_call, request: any) =>
          JSON.parse(request.contents).map((x: any) => ({ id: x.id, low: 10, high: 20 })) as any,
      );
    const a = new PriceEstimateService(db),
      b = new PriceEstimateService(db);
    const [one, two] = await Promise.all([
      a.estimate([], [], [first]),
      b.estimate([], [], [first]),
    ]);
    expect(one.estimates).toEqual(two.estimates);
    expect(generate).toHaveBeenCalledTimes(1);
    delete process.env.GEMINI_API_KEY;
    expect((await new PriceEstimateService(db).estimate([], [], [first])).estimates).toEqual(
      one.estimates,
    );
    process.env.GEMINI_API_KEY = "test-only";
    await b.estimate([], [], [second]);
    expect(generate).toHaveBeenCalledTimes(2);
  });
});
