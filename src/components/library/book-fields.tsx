import { inputCls, labelCls } from "@/components/library/library-ui";

/** Book form fields shared by the add and edit forms. */
export function BookFields({
  categories,
  courses,
  values,
}: {
  categories: Array<{ categoryId: number; name: string }>;
  courses: Array<{ courseId: number; code: string; title: string }>;
  values?: {
    title: string;
    author: string | null;
    publisher: string | null;
    edition: string | null;
    isbn: string | null;
    callNo: string | null;
    publicationYear: number | null;
    categoryId: number;
    courseId: number | null;
  };
}) {
  return (
    <>
      <div className="sm:col-span-2">
        <label htmlFor="title" className={labelCls}>
          Title
        </label>
        <input id="title" name="title" required maxLength={255} defaultValue={values?.title} className={inputCls} />
      </div>
      <div>
        <label htmlFor="author" className={labelCls}>
          Author(s)
        </label>
        <input id="author" name="author" maxLength={255} defaultValue={values?.author ?? ""} className={inputCls} />
      </div>
      <div>
        <label htmlFor="publisher" className={labelCls}>
          Publisher
        </label>
        <input id="publisher" name="publisher" maxLength={255} defaultValue={values?.publisher ?? ""} className={inputCls} />
      </div>
      <div>
        <label htmlFor="edition" className={labelCls}>
          Edition
        </label>
        <input id="edition" name="edition" maxLength={50} placeholder="e.g. 3rd" defaultValue={values?.edition ?? ""} className={inputCls} />
      </div>
      <div>
        <label htmlFor="publicationYear" className={labelCls}>
          Year
        </label>
        <input id="publicationYear" name="publicationYear" type="number" min="1800" max="2100" defaultValue={values?.publicationYear ?? ""} className={inputCls} />
      </div>
      <div>
        <label htmlFor="isbn" className={labelCls}>
          ISBN
        </label>
        <input id="isbn" name="isbn" maxLength={30} placeholder="10 or 13 digits" defaultValue={values?.isbn ?? ""} className={inputCls} />
      </div>
      <div>
        <label htmlFor="callNo" className={labelCls}>
          Call number
        </label>
        <input id="callNo" name="callNo" maxLength={50} placeholder="e.g. 610.73 BRU" defaultValue={values?.callNo ?? ""} className={inputCls} />
      </div>
      <div>
        <label htmlFor="categoryId" className={labelCls}>
          Category
        </label>
        <select id="categoryId" name="categoryId" required defaultValue={values?.categoryId ?? ""} className={inputCls}>
          <option value="" disabled>
            Choose…
          </option>
          {categories.map((c) => (
            <option key={c.categoryId} value={c.categoryId}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="courseId" className={labelCls}>
          Course (reading list)
        </label>
        <select id="courseId" name="courseId" defaultValue={values?.courseId ?? ""} className={inputCls}>
          <option value="">None</option>
          {courses.map((c) => (
            <option key={c.courseId} value={c.courseId}>
              {c.code} {c.title}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}
