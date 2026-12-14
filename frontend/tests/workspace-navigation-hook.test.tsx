import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useWorkspaceNavigation } from "../src/components/use-workspace-navigation";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/courses/course/practice",
  useRouter: () => router,
}));

beforeEach(() => { vi.clearAllMocks(); });

it("keeps a click that is on its way when the shown address is corrected to itself", () => {
  window.history.replaceState(null, "", "/courses/course/attempts/a/results");
  const { result } = renderHook(() => useWorkspaceNavigation(() => true));
  act(() => {
    result.current.navigate("/courses/course/progress");
    result.current.navigate("/courses/course/attempts/a/results", true, true);
  });
  expect(router.push).toHaveBeenCalledExactlyOnceWith("/courses/course/progress", { scroll: false });
  expect(router.replace).not.toHaveBeenCalled();
});

it("honors the last destination when returning before the previous navigation commits", () => {
  window.history.replaceState(null, "", "/courses/course/practice");
  const { result } = renderHook(() => useWorkspaceNavigation(() => true));
  act(() => { result.current.navigate("/courses/course/practice"); });
  expect(router.push).not.toHaveBeenCalled();
  act(() => {
    result.current.navigate("/courses/course/progress");
    result.current.navigate("/courses/course/practice");
  });
  expect(router.push.mock.calls).toEqual([
    ["/courses/course/progress", { scroll: false }],
    ["/courses/course/practice", { scroll: false }],
  ]);
});
