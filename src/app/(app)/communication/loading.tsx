import { SkyPage, sky } from "@/components/sky/kit";

/** Shown at once while a notices page loads: a thin bar at the top and a soft outline of the page. */
export default function Loading() {
  return (
    <SkyPage>
      <div className={sky.loadingBar} role="progressbar" aria-label="Loading" />
      <div aria-hidden>
        <div className={sky.skeleton} style={{ width: 120, height: 12, marginBottom: 12 }} />
        <div className={sky.skeleton} style={{ width: 260, height: 28, marginBottom: 28 }} />
        <div className={sky.skeleton} style={{ height: 44, marginBottom: 18 }} />
        <div className={sky.skeleton} style={{ height: 320, borderRadius: 22 }} />
      </div>
    </SkyPage>
  );
}
