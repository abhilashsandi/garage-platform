/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ReactNode } from 'react';
import type { P } from './shared';
import { Stack } from './components/Stack';
import { Grid } from './components/Grid';
import { Card } from './components/Card';
import { Details } from './components/Details';
import { Heading } from './components/Heading';
import { Text } from './components/Text';
import { Button } from './components/Button';
import { Link } from './components/Link';
import { Alert } from './components/Alert';
import { Badge } from './components/Badge';
import { Stat } from './components/Stat';
import { Divider } from './components/Divider';
import { EmptyState } from './components/EmptyState';
import { DataList } from './components/DataList';
import { DataTable } from './components/DataTable';
import { Pager } from './components/Pager';
import { Chart } from './components/Chart';
import { Form } from './components/Form';
import { TextField } from './components/forms/TextField';
import { TextArea } from './components/forms/TextArea';
import { NumberField } from './components/forms/NumberField';
import { DateField } from './components/forms/DateField';
import { Checkbox } from './components/forms/Checkbox';
import { Select } from './components/forms/Select';

/** Every component a screen can name. One file each, in components/ (forms in components/forms/). */
export const registry: Record<string, (p: P) => ReactNode> = {
  Stack, Grid, Card, Details, Heading, Text, Button, Link, Alert, Badge, Stat, Divider, EmptyState, DataList, DataTable, Pager, Chart, Form, TextField, TextArea, NumberField, DateField, Checkbox, Select,
};

/** A team's own component. The app adds it here; a screen that names it then draws it. */
export function registerComponent(type: string, Component: (p: { props: Record<string, any> }) => ReactNode) {
  registry[type] = (p) => <Component props={p.props} />;
}
