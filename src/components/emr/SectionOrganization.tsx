import { PrescriptionData } from './types';
import { docHomeLogo, xzecureLogo } from './logoBase64';

export default function SectionOrganization({ data, update }: { data: PrescriptionData, update: (data: Partial<PrescriptionData>) => void }) {
  return (
    <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
      <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">1. Organization Details</h3>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Organization Type</label>
          <select 
            className="w-full border-gray-300 rounded-md shadow-sm focus:border-blue-500 focus:ring-blue-500 p-2 border"
            value={data.organization.type}
            onChange={(e) => {
              const type = e.target.value as any;
              let org = { ...data.organization, type };
              if (type === 'XzeCure') {
                org = { ...org, name: 'XzeCure Home Healthcare', phone: '+91 82000 95782 / +91 63551 37969', email: 'xzecure2022@gmail.com', website: 'www.xzecure.com', address: 'Ahmedabad, Gujarat', logoUrl: xzecureLogo };
              } else if (type === 'DocHome') {
                org = { ...org, name: 'DocHome', phone: '8910470711', email: '', website: '', address: '', logoUrl: docHomeLogo };
              } else if (type === 'ThirdParty') {
                org = { ...org, name: '', phone: '', email: '', website: '', address: '', logoUrl: null };
              }
              update({ organization: org });
            }}
          >
            <option value="XzeCure">XzeCure</option>
            <option value="DocHome">DocHome (Partner Vendor)</option>
            <option value="ThirdParty">Third Party Vendor</option>
            <option value="Custom">Custom Organization</option>
          </select>
        </div>
        {(data.organization.type !== 'XzeCure' && data.organization.type !== 'DocHome') && (
          <>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Organization Name</label>
              <input type="text" className="w-full border-gray-300 rounded-md shadow-sm p-2 border" value={data.organization.name} onChange={e => update({ organization: { ...data.organization, name: e.target.value } })} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Phone Number</label>
              <input type="text" className="w-full border-gray-300 rounded-md shadow-sm p-2 border" value={data.organization.phone} onChange={e => update({ organization: { ...data.organization, phone: e.target.value } })} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
              <input type="text" className="w-full border-gray-300 rounded-md shadow-sm p-2 border" value={data.organization.email} onChange={e => update({ organization: { ...data.organization, email: e.target.value } })} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Website</label>
              <input type="text" className="w-full border-gray-300 rounded-md shadow-sm p-2 border" value={data.organization.website} onChange={e => update({ organization: { ...data.organization, website: e.target.value } })} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Address</label>
              <input type="text" className="w-full border-gray-300 rounded-md shadow-sm p-2 border" value={data.organization.address} onChange={e => update({ organization: { ...data.organization, address: e.target.value } })} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
