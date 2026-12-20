import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const Privacy = () => {
  return (
    <div className="container mx-auto py-10 px-4 max-w-4xl">
      <Card className="border-none shadow-lg bg-card/50 backdrop-blur-sm">
        <CardHeader className="text-center pb-8">
          <CardTitle className="text-3xl font-bold text-primary">Privacy Policy</CardTitle>
          <p className="text-muted-foreground mt-2">LifeLink Grid Data Protection & Compliance</p>
        </CardHeader>
        <CardContent className="space-y-8 text-sm md:text-base leading-relaxed">
          <section>
            <h3 className="text-xl font-semibold mb-3 text-foreground">1. Data Collection</h3>
            <p>
              LifeLink Grid collects the following information to facilitate emergency blood donation:
            </p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              <li>Personal Identification: Full name and unique Donor ID.</li>
              <li>Medical demo fields: Blood group, sex, consent, and fictional last-donation date.</li>
              <li>College Data: A placeholder college name for each fictional student.</li>
              <li>Location Data: College and hospital coordinates used only for local distance calculations.</li>
              <li>Activity Logs: History of donations and responses to alerts.</li>
            </ul>
          </section>

          <section>
            <h3 className="text-xl font-semibold mb-3 text-foreground">2. Purpose of Processing</h3>
            <p>
              Your data is processed exclusively for:
            </p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              <li>Matching eligible donors with urgent hospital requirements.</li>
              <li>Recording local sample alerts; this demonstration does not send SMS or email.</li>
              <li>Maintaining a transparent and cryptographically verifiable audit trail of blood donations.</li>
            </ul>
          </section>

          <section>
            <h3 className="text-xl font-semibold mb-3 text-foreground">3. Data Retention</h3>
            <p>
              Donor activity records and response logs are retained for a period of 90 days following the last activity to ensure operational transparency and compliance with medical standards. After this period, records are archived or anonymized.
            </p>
          </section>

          <section>
            <h3 className="text-xl font-semibold mb-3 text-foreground">4. Consent & Rights (DPDP Act 2023)</h3>
            <p>
              In compliance with India's Digital Personal Data Protection (DPDP) Act 2023:
            </p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              <li>Participation is voluntary and based on explicit consent.</li>
              <li>Donors have the right to withdraw consent at any time.</li>
              <li>To withdraw consent or request data deletion, please contact us at <span className="text-primary font-medium">lifelink@example.com</span> or update your preferences in the donor portal.</li>
            </ul>
          </section>

          <section>
            <h3 className="text-xl font-semibold mb-3 text-foreground">5. Data Sharing</h3>
            <p>
              We do NOT sell or share your personal data with third-party marketing agencies. Data is only visible to authorized hospital administrators and emergency response coordinators during active alerts.
            </p>
          </section>

          <div className="pt-6 border-t border-border/50 text-center text-xs text-muted-foreground">
            Last updated: February 27, 2026 • LifeLink Grid Compliance Office
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default Privacy;
