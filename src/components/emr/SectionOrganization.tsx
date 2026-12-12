import { PrescriptionData } from './types';
import { docHomeLogo, xzecureLogo } from './logoBase64';
import { Field, inputCls } from './ui';

export default function SectionOrganization({ data, update }: { data: PrescriptionData; update: (data: Partial<PrescriptionData>) => void }) {
  const org = data.organization;
  const set = (patch: Partial<PrescriptionData['organization']>) => update({ organization: { ...org, ...patch } });
  const custom = org.type !== 'XzeCure' && org.type !== 'DocHome';
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      <Field label="Organization on the letterhead" htmlFor="org-type">
        <select
          id="org-type"
          className={inputCls}
          value={org.type}
          onChange={(e) => {
            const type = e.target.value as PrescriptionData['organization']['type'];
            let next = { ...org, type };
            if (type === 'XzeCure') {
              next = { ...next, name: 'XzeCure Home Healthcare', phone: '+91 82000 95782 / +91 63551 37969', email: 'xzecure2022@gmail.com', website: 'www.xzecure.com', address: 'Ahmedabad, Gujarat', logoUrl: xzecureLogo };
            } else if (type === 'DocHome') {
              next = { ...next, name: 'DocHome', phone: '8910470711', email: '', website: '', address: '', logoUrl: docHomeLogo };
            } else if (type === 'ThirdParty') {
              next = { ...next, name: '', phone: '', email: '', website: '', address: '', logoUrl: null };
            }
            update({ organization: next });
          }}
        >
          <option value="XzeCure">XzeCure</option>
          <option value="DocHome">DocHome (Partner Vendor)</option>
          <option value="ThirdParty">Third Party Vendor</option>
          <option value="Custom">Custom Organization</option>
        </select>
      </Field>
      {custom && (
        <>
          <Field label="Organization name"><input type="text" className={inputCls} value={org.name} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label="Phone"><input type="tel" className={inputCls} value={org.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
          <Field label="Email"><input type="email" className={inputCls} value={org.email} onChange={(e) => set({ email: e.target.value })} /></Field>
          <Field label="Website"><input type="text" className={inputCls} value={org.website} onChange={(e) => set({ website: e.target.value })} /></Field>
          <Field label="Address"><input type="text" className={inputCls} value={org.address} onChange={(e) => set({ address: e.target.value })} /></Field>
        </>
      )}
    </div>
  );
}
