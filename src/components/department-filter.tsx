import { departmentFilterValue, type DepartmentFilter } from "@/lib/department-scope-rules";

/**
 * Department picker for review pages; submit with the surrounding GET form.
 * Hidden while there is only one department and the user heads none.
 */
export function DepartmentFilterSelect({
  filter,
  headsSome,
  departments,
  className,
}: {
  filter: DepartmentFilter;
  headsSome: boolean;
  departments: { deptId: number; name: string }[];
  className?: string;
}) {
  if (departments.length <= 1 && !headsSome) return null;
  return (
    <div>
      <label htmlFor="dept-filter" className="mb-1 block text-xs font-medium text-slate-600">
        Department
      </label>
      <select
        id="dept-filter"
        name="deptId"
        defaultValue={departmentFilterValue(filter)}
        className={className ?? "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"}
      >
        {headsSome ? <option value="mine">Departments I head</option> : null}
        <option value="">All departments</option>
        {departments.map((d) => (
          <option key={d.deptId} value={d.deptId}>
            {d.name}
          </option>
        ))}
      </select>
    </div>
  );
}
