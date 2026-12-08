/** Sign up to advertise: who you are, then your ID (individuals) or registration (businesses). A person
 * checks it before the first ad. Web twin: Web/components/adsmanager/AccountForm.tsx. */
import React, { useState } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ShieldCheck, Upload } from 'lucide-react-native';
import { API_BASE_URL } from '../../config/api';
import { adsCall } from '../../utils/adsApi';
import { uploadToR2 } from '../../utils/upload';
import { rs } from '../../utils/responsive';
import T from '../../utils/theme';
import { am } from './adsShared';

const Chip = ({ label, on, onPress }) => (
  <TouchableOpacity style={[am.chip, on && am.chipOn]} onPress={onPress} accessibilityState={{ selected: !!on }}>
    <Text style={[am.chipText, on && am.chipTextOn]}>{label}</Text>
  </TouchableOpacity>
);

const Field = ({ label, ...props }) => (
  <View style={{ gap: 6 }}>
    <Text style={am.label}>{label}</Text>
    <TextInput style={am.input} placeholderTextColor={T.textMuted} {...props} />
  </View>
);

async function sendDocument(doc) {
  const token = await AsyncStorage.getItem('token');
  const form = new FormData();
  form.append('file', { uri: doc.uri, name: doc.name || 'document', type: doc.mimeType || 'image/jpeg' });
  const res = await fetch(`${API_BASE_URL}/api/v1/ads-manager/advertiser/document`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form,
  });
  if (!res.ok) {
    const d = (await res.json().catch(() => ({})))?.detail;
    throw new Error(typeof d === 'string' ? d : "Couldn't upload the document.");
  }
}

export default function AdsAccount({ rules, advertiser, onSaved }) {
  const [kind, setKind] = useState(advertiser?.kind || 'business');
  const [f, setF] = useState({
    name: advertiser?.name || '', category: advertiser?.category || '', country: advertiser?.country || '',
    email: advertiser?.email || '', phone: advertiser?.phone || '', website: advertiser?.website || '', reg_number: advertiser?.reg_number || '',
  });
  const [logo, setLogo] = useState(null);
  const [doc, setDoc] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const put = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const cats = rules.categories.filter((c) => kind === 'business' || c.individual);
  const needsDoc = !advertiser?.has_document || advertiser.status === 'rejected';

  const pickLogo = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, allowsEditing: true, aspect: [1, 1] });
    if (!r.canceled) setLogo(r.assets[0]);
  };
  const pickDoc = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], copyToCacheDirectory: true });
    if (!r.canceled) setDoc(r.assets[0]);
  };

  const save = async () => {
    setError('');
    if (!f.name.trim() || !f.category || !f.country.trim() || !f.email.trim() || !f.phone.trim()) { setError('Fill in every field.'); return; }
    if (needsDoc && !doc) { setError(kind === 'business' ? 'Add your registration certificate or ID.' : 'Add a photo of your ID.'); return; }
    try {
      let logo_url = advertiser?.logo_url || null;
      if (logo) { setBusy('Uploading logo…'); logo_url = await uploadToR2(logo.uri, 'image', 'image/jpeg'); }
      setBusy('Saving…');
      const r = await adsCall('/ads-manager/advertiser', {
        body: { kind, ...f, website: f.website.trim() || null, reg_number: f.reg_number.trim() || null, logo_url },
      });
      if (doc) { setBusy('Uploading document…'); await sendDocument(doc); }
      onSaved({ ...r.advertiser, has_document: true, status: 'pending' });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <View style={am.card}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ width: rs(40), height: rs(40), borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: T.primaryDim }}>
          <ShieldCheck size={rs(20)} color={T.primary} strokeWidth={2} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={am.title}>Get verified</Text>
          <Text style={am.hint}>A person checks every advertiser before their first ad. Usually within a day.</Text>
        </View>
      </View>
      {advertiser?.status === 'rejected' && advertiser.note ? <Text style={[am.note, am.noteBad]}>{advertiser.note}</Text> : null}

      <View style={am.chips}>
        <Chip label="Business" on={kind === 'business'} onPress={() => setKind('business')} />
        <Chip label="Individual" on={kind === 'individual'} onPress={() => { setKind('individual'); if (!rules.categories.find((c) => c.id === f.category)?.individual) put('category', ''); }} />
      </View>
      <Text style={am.hint}>{kind === 'business' ? 'A shop, brand, venue or service.' : 'Creators and freelancers: DJs, photographers, makeup artists, trainers, tutors.'}</Text>

      <Field label={kind === 'business' ? 'Business name' : 'Name people know you by'} value={f.name} onChangeText={(v) => put('name', v)} maxLength={60} />
      <Text style={am.label}>Category</Text>
      <View style={am.chips}>{cats.map((c) => <Chip key={c.id} label={c.label} on={f.category === c.id} onPress={() => put('category', c.id)} />)}</View>
      <Field label="Country" value={f.country} onChangeText={(v) => put('country', v)} maxLength={60} />
      <Field label="Phone" value={f.phone} onChangeText={(v) => put('phone', v)} keyboardType="phone-pad" maxLength={20} />
      <Field label="Email for receipts" value={f.email} onChangeText={(v) => put('email', v.trim())} keyboardType="email-address" autoCapitalize="none" maxLength={120} />
      <Field label={kind === 'individual' ? 'Website or page (optional)' : 'Website or page'} value={f.website} onChangeText={(v) => put('website', v.trim())}
        placeholder="https://…" autoCapitalize="none" keyboardType="url" maxLength={300} />
      {kind === 'business' ? <Field label="Registration number (if no website)" value={f.reg_number} onChangeText={(v) => put('reg_number', v)} maxLength={60} /> : null}

      <TouchableOpacity style={am.file} onPress={pickLogo}>
        <Upload size={rs(16)} color={T.textSecondary} strokeWidth={2} />
        <Text style={am.fileText} numberOfLines={1}>{logo ? 'Logo added' : 'Logo or photo (optional)'}</Text>
      </TouchableOpacity>
      <TouchableOpacity style={am.file} onPress={pickDoc}>
        <Upload size={rs(16)} color={T.textSecondary} strokeWidth={2} />
        <Text style={am.fileText} numberOfLines={1}>{doc ? doc.name : needsDoc ? (kind === 'business' ? 'Registration or ID' : 'Photo of your ID') : 'Replace document'}</Text>
      </TouchableOpacity>
      <Text style={am.hint}>Your document is private: only Anonixx sees it, and it's deleted 30 days after we decide.</Text>

      {error ? <Text style={am.err}>{error}</Text> : null}
      <TouchableOpacity style={[am.primary, !!busy && { opacity: 0.6 }]} onPress={save} disabled={!!busy}>
        <Text style={am.primaryText}>{busy || (advertiser ? 'Send again' : 'Send for verification')}</Text>
      </TouchableOpacity>
    </View>
  );
}
