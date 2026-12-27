import { CrmTabs } from "./crm-tabs";

// Pages keep importing { CrmNav } from this path. The portal layout already
// tells the tabs whether the viewer is an admin.
export function CrmNav() {
  return <CrmTabs />;
}
